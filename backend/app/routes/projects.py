import logging
from datetime import datetime, timezone
from typing import List, Optional
from urllib.parse import unquote, urlparse
from uuid import uuid4
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile, status
from app.config import SUPABASE_URL
from app.database import db, get_supabase_admin_client
from app.routes.auth import get_current_user
from app.schemas.auth import UserResponse
from app.schemas.projects import (
    ProjectCreate,
    ProjectDeleteRequest,
    ProjectDeleteResponse,
    ProjectImageUpdateResponse,
    ProjectResponse,
    ProjectUpdate,
)
from app.schemas.tasks import TaskBase

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api/projects", tags=["Projetos"])
PROJECT_IMAGES_BUCKET = "project-cover-images"
MAX_PROJECT_IMAGE_SIZE = 4 * 1024 * 1024
PROJECT_IMAGE_TYPES = {
    "image/jpeg": (b"\xff\xd8\xff", ".jpg"),
    "image/png": (b"\x89PNG\r\n\x1a\n", ".png"),
    "image/webp": (b"RIFF", ".webp"),
}


def _validate_project_image(content: bytes, content_type: str) -> str:
    if len(content) > MAX_PROJECT_IMAGE_SIZE:
        raise HTTPException(status_code=413, detail="A imagem deve ter no máximo 4 MB.")

    image_type = PROJECT_IMAGE_TYPES.get(content_type)
    if not image_type:
        raise HTTPException(
            status_code=415,
            detail="Formato de imagem não suportado. Use JPG, PNG ou WebP.",
        )

    signature, extension = image_type
    if content_type == "image/webp":
        valid_signature = (
            content.startswith(signature)
            and len(content) >= 12
            and content[8:12] == b"WEBP"
        )
    else:
        valid_signature = content.startswith(signature)

    if not valid_signature:
        raise HTTPException(status_code=415, detail="O arquivo enviado não é uma imagem válida.")

    return extension


def _ensure_project_images_bucket(storage) -> None:
    buckets = storage.list_buckets()
    bucket = next(
        (item for item in buckets if getattr(item, "id", None) == PROJECT_IMAGES_BUCKET),
        None,
    )
    if bucket is None:
        storage.create_bucket(PROJECT_IMAGES_BUCKET, options={"public": True})
    elif not getattr(bucket, "public", False):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"O bucket {PROJECT_IMAGES_BUCKET} precisa ser público.",
        )


def _project_image_object_path(image_url: Optional[str]) -> Optional[str]:
    if not image_url or not SUPABASE_URL:
        return None

    image = urlparse(image_url)
    supabase = urlparse(SUPABASE_URL)
    bucket_prefix = f"/storage/v1/object/public/{PROJECT_IMAGES_BUCKET}/"

    if image.scheme != supabase.scheme or image.netloc != supabase.netloc:
        return None
    if not image.path.startswith(bucket_prefix):
        return None

    return unquote(image.path[len(bucket_prefix):])


def _serialize_task(task):
    return {
        "id": task.id,
        "kanban_id": task.kanban_id,
        "title": task.title,
        "description": task.description,
        "status": task.status,
        "priority": task.priority,
        "due_date": str(task.due_date) if task.due_date else None,
        "assignee_id": task.assigneeId,
        "assignee": {
            "id": task.assignee.id,
            "email": task.assignee.email,
            "first_name": task.assignee.firstName,
            "last_name": task.assignee.lastName,
            "full_name": f"{task.assignee.firstName} {task.assignee.lastName}".strip(),
            "avatar_url": task.assignee.avatarUrl or task.assignee.defaultAvatar,
        } if task.assignee else None,
        "created_at": str(task.createdAt) if task.createdAt else None,
        "updated_at": str(task.updatedAt) if task.updatedAt else None,
    }


@router.get("", response_model=List[ProjectResponse])
@router.get("/", response_model=List[ProjectResponse])
async def list_projects():
    """
    Lista todos os projetos cadastrados.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
    try:
        projects = await db.project.find_many(
            order={"name": "asc"},
            include={"teams": True}
        )
        return [
            ProjectResponse(
                id=p.id,
                name=p.name,
                description=p.description,
                image_url=p.imageUrl,
                created_at=str(p.createdAt) if hasattr(p, "createdAt") else None,
                teams_count=len(p.teams) if p.teams else 0
            )
            for p in projects
        ]
    except Exception as e:
        logger.error(f"Erro ao listar projetos: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro ao listar projetos: {str(e)}"
        )

@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project(data: ProjectCreate):
    """
    Cria um novo projeto.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
    try:
        project = await db.project.create(
            data={
                "name": data.name.strip(),
                "description": data.description.strip() if data.description else None
            }
        )
        return ProjectResponse(
            id=project.id,
            name=project.name,
            description=project.description,
            image_url=project.imageUrl,
            created_at=str(project.createdAt) if hasattr(project, "createdAt") else None,
            teams_count=0
        )
    except Exception as e:
        logger.error(f"Erro ao criar projeto: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao criar projeto: {str(e)}"
        )

@router.post("/with-image", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project_with_image(
    name: str = Form(..., min_length=1, max_length=100),
    description: Optional[str] = Form(None),
    image: UploadFile = File(...),
):
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )

    project_name = name.strip()
    if not project_name:
        raise HTTPException(status_code=422, detail="Informe o nome do projeto.")

    content = await image.read(MAX_PROJECT_IMAGE_SIZE + 1)
    content_type = (image.content_type or "").split(";")[0].lower()
    extension = _validate_project_image(content, content_type)

    image_path = f"projects/{uuid4().hex}{extension}"
    storage = None
    try:
        storage = get_supabase_admin_client().storage
        _ensure_project_images_bucket(storage)
        bucket = storage.from_(PROJECT_IMAGES_BUCKET)
        bucket.upload(
            image_path,
            content,
            file_options={"content-type": content_type},
        )
        image_url = bucket.get_public_url(image_path)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Erro ao enviar imagem do projeto para o Supabase Storage.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Não foi possível enviar a imagem do projeto."
        ) from e

    try:
        project = await db.project.create(
            data={
                "name": project_name,
                "description": description.strip() if description and description.strip() else None,
                "imageUrl": image_url,
            }
        )
    except Exception as e:
        try:
            if storage is not None:
                storage.from_(PROJECT_IMAGES_BUCKET).remove([image_path])
        except Exception:
            logger.exception("Não foi possível remover a imagem após falha ao criar o projeto.")
        logger.error(f"Erro ao criar projeto com imagem: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao criar projeto: {str(e)}"
        ) from e

    return ProjectResponse(
        id=project.id,
        name=project.name,
        description=project.description,
        image_url=project.imageUrl,
        created_at=str(project.createdAt) if hasattr(project, "createdAt") else None,
        teams_count=0
    )

@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(project_id: str):
    """
    Retorna os detalhes de um projeto específico.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
    project = await db.project.find_unique(
        where={"id": project_id},
        include={"teams": True}
    )
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")
    return ProjectResponse(
        id=project.id,
        name=project.name,
        description=project.description,
        image_url=project.imageUrl,
        created_at=str(project.createdAt) if hasattr(project, "createdAt") else None,
        teams_count=len(project.teams) if project.teams else 0
    )


@router.patch("/{project_id}", response_model=ProjectResponse)
async def update_project(project_id: str, data: ProjectUpdate):
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )

    project_name = data.name.strip()
    if not project_name:
        raise HTTPException(status_code=422, detail="Informe o nome do projeto.")

    existing_project = await db.project.find_unique(where={"id": project_id})
    if not existing_project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")

    try:
        project = await db.project.update(
            where={"id": project_id},
            data={
                "name": project_name,
                "description": data.description.strip() if data.description and data.description.strip() else None,
            },
            include={"teams": True},
        )
    except Exception as e:
        logger.exception("Erro ao atualizar projeto %s.", project_id)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não foi possível atualizar o projeto."
        ) from e

    return ProjectResponse(
        id=project.id,
        name=project.name,
        description=project.description,
        image_url=project.imageUrl,
        created_at=str(project.createdAt) if hasattr(project, "createdAt") else None,
        teams_count=len(project.teams) if project.teams else 0,
    )


@router.patch("/{project_id}/with-image", response_model=ProjectImageUpdateResponse)
async def update_project_with_image(
    project_id: str,
    name: str = Form(..., min_length=1, max_length=100),
    description: Optional[str] = Form(None),
    image: Optional[UploadFile] = File(None),
    remove_image: bool = Form(False),
):
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )

    project_name = name.strip()
    if not project_name:
        raise HTTPException(status_code=422, detail="Informe o nome do projeto.")
    if image and remove_image:
        raise HTTPException(
            status_code=422,
            detail="Envie uma imagem nova ou remova a imagem atual, não ambos.",
        )

    existing_project = await db.project.find_unique(where={"id": project_id})
    if not existing_project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")

    old_image_url = existing_project.imageUrl
    storage = None
    uploaded_image_path = None
    new_image_url = old_image_url
    if image:
        content = await image.read(MAX_PROJECT_IMAGE_SIZE + 1)
        content_type = (image.content_type or "").split(";")[0].lower()
        extension = _validate_project_image(content, content_type)

        uploaded_image_path = f"projects/{uuid4().hex}{extension}"
        try:
            storage = get_supabase_admin_client().storage
            _ensure_project_images_bucket(storage)
            bucket = storage.from_(PROJECT_IMAGES_BUCKET)
            bucket.upload(
                uploaded_image_path,
                content,
                file_options={"content-type": content_type},
            )
            new_image_url = bucket.get_public_url(uploaded_image_path)
        except HTTPException:
            raise
        except Exception as e:
            if storage is not None:
                try:
                    storage.from_(PROJECT_IMAGES_BUCKET).remove([uploaded_image_path])
                except Exception:
                    logger.exception("Não foi possível limpar o upload incompleto da imagem do projeto.")
            logger.exception("Erro ao enviar a nova imagem do projeto para o Supabase Storage.")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Não foi possível enviar a imagem do projeto.",
            ) from e
    elif remove_image:
        new_image_url = None

    update_data = {
        "name": project_name,
        "description": description.strip() if description and description.strip() else None,
    }
    if image or remove_image:
        update_data["imageUrl"] = new_image_url

    try:
        project = await db.project.update(
            where={"id": project_id},
            data=update_data,
            include={"teams": True},
        )
    except Exception as e:
        if uploaded_image_path and storage is not None:
            try:
                storage.from_(PROJECT_IMAGES_BUCKET).remove([uploaded_image_path])
            except Exception:
                logger.exception("Não foi possível remover a imagem após falha ao atualizar o projeto.")
        logger.exception("Erro ao atualizar projeto %s.", project_id)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não foi possível atualizar o projeto.",
        ) from e

    old_image_path = _project_image_object_path(old_image_url)
    warning = None
    if old_image_path and old_image_url != new_image_url:
        try:
            if storage is None:
                storage = get_supabase_admin_client().storage
            storage.from_(PROJECT_IMAGES_BUCKET).remove([old_image_path])
        except Exception:
            warning = "Projeto atualizado, mas não foi possível remover a imagem anterior do armazenamento."
            logger.exception("Não foi possível remover a imagem anterior do projeto %s.", project_id)

    return ProjectImageUpdateResponse(
        id=project.id,
        name=project.name,
        description=project.description,
        image_url=project.imageUrl,
        created_at=str(project.createdAt) if hasattr(project, "createdAt") else None,
        teams_count=len(project.teams) if project.teams else 0,
        warning=warning,
    )


@router.delete("/{project_id}", response_model=ProjectDeleteResponse)
async def delete_project(
    project_id: str,
    data: ProjectDeleteRequest = Body(...),
):
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )

    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")
    if data.confirm_name.strip() != project.name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O nome digitado não corresponde ao nome do projeto."
        )

    image_path = _project_image_object_path(project.imageUrl)
    try:
        await db.project.delete(where={"id": project_id})
    except Exception as e:
        logger.exception("Erro ao excluir projeto %s.", project_id)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Não foi possível excluir o projeto."
        ) from e

    warning = None
    if image_path:
        try:
            get_supabase_admin_client().storage.from_(PROJECT_IMAGES_BUCKET).remove([image_path])
        except Exception:
            warning = "O projeto foi excluído, mas não foi possível remover sua imagem do armazenamento."
            logger.exception("Não foi possível remover a imagem do projeto excluído %s.", project_id)

    return ProjectDeleteResponse(
        message="Projeto excluído com sucesso.",
        warning=warning,
    )


@router.get("/{project_id}/kanban")
async def get_project_kanban(project_id: str):
    """
    Retorna o kanban de um projeto junto com suas tarefas.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
    
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")
        
    kanban = await db.kanbans.find_unique(
        where={"project_id": project_id},
        include={"tasks": {"include": {"assignee": True}}}
    )
    if not kanban:
        return {"id": None, "project_id": project_id, "tasks": []}
        
    tasks = [_serialize_task(task) for task in (kanban.tasks or [])]
        
    return {
        "id": kanban.id,
        "project_id": kanban.project_id,
        "created_at": str(kanban.created_at) if kanban.created_at else None,
        "updated_at": str(kanban.updated_at) if kanban.updated_at else None,
        "tasks": tasks
    }


@router.post("/{project_id}/tasks", status_code=status.HTTP_201_CREATED)
async def create_project_task(
    project_id: str,
    data: TaskBase,
    current_user: UserResponse = Depends(get_current_user),
):
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado.",
        )

    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Projeto não encontrado.")

    if not data.title.strip():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Informe o título da tarefa.")
    if data.status not in {"todo", "in_progress", "review", "done"}:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Status inválido.")
    if data.priority not in {"low", "medium", "high"}:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Prioridade inválida.")

    teams = await db.team.find_many(
        where={"projectId": project_id},
        include={"owner": True, "members": True},
    )
    project_user_ids = {
        user.id
        for team in teams
        for user in [team.owner, *team.members]
    }
    if current_user.id not in project_user_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Você não tem acesso para criar tarefas neste projeto.",
        )
    if data.assignee_id and data.assignee_id not in project_user_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="O responsável precisa pertencer a uma equipe deste projeto.",
        )

    kanban = await db.kanbans.find_unique(where={"project_id": project_id})
    if not kanban:
        kanban = await db.kanbans.create(
            data={
                "id": str(uuid4()),
                "project_id": project_id,
                "updated_at": datetime.now(timezone.utc),
            }
        )

    task = await db.task.create(
        data={
            "kanban_id": kanban.id,
            "title": data.title.strip(),
            "description": data.description.strip() if data.description else None,
            "status": data.status,
            "priority": data.priority,
            "due_date": data.due_date,
            "assigneeId": data.assignee_id,
        },
        include={"assignee": True},
    )
    try:
        await db.taskactivity.create(
            data={
                "taskId": task.id,
                "projectId": project_id,
                "actorId": current_user.id,
                "action": "created",
                "taskTitle": task.title,
                "status": task.status,
            }
        )
    except Exception as log_err:
        logger.warning(f"Falha ao registrar atividade de criação da tarefa {task.id}: {log_err}")
    if data.assignee_id:
        try:
            actor_name = current_user.full_name or current_user.email
            await db.notification.create(
                data={
                    "userId": data.assignee_id,
                    "title": "Nova tarefa atribuída",
                    "message": f"{actor_name} atribuiu você à tarefa \"{task.title}\".",
                    "type": "task_assigned",
                    "link": f"/projetos/{project_id}",
                }
            )
        except Exception as notif_err:
            logger.warning(f"Falha ao criar notificação de assign da tarefa {task.id}: {notif_err}")
    return _serialize_task(task)


@router.get("/{project_id}/users")
async def get_project_users(project_id: str):
    """
    Retorna os usuários associados ao projeto (através das equipes).
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
        
    teams = await db.team.find_many(
        where={"projectId": project_id},
        include={"owner": True, "members": True}
    )
    users_dict = {}
    if teams:
        for team in teams:
            for member in [team.owner, *team.members]:
                if member.id not in users_dict:
                    users_dict[member.id] = {
                        "id": member.id,
                        "email": member.email,
                        "first_name": member.firstName,
                        "last_name": member.lastName,
                        "full_name": f"{member.firstName} {member.lastName}".strip(),
                        "avatar_url": member.avatarUrl or member.defaultAvatar,
                        "role": member.role,
                        "team_name": team.name,
                    }
                
    return list(users_dict.values())
