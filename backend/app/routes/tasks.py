import logging
from fastapi import APIRouter, Depends, HTTPException, status
from app.database import db
from app.routes.auth import get_current_user
from app.schemas.auth import UserResponse
from app.schemas.tasks import TaskStatusUpdate, TaskUpdate

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api/tasks", tags=["Tarefas"])

@router.put("/{task_id}")
async def update_task(
    task_id: str,
    data: TaskUpdate,
    current_user: UserResponse = Depends(get_current_user),
):
    """
    Atualiza todos os dados editáveis de uma tarefa.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
        
    try:
        previous = await db.task.find_unique(where={"id": task_id})
        previous_assignee_id = previous.assigneeId if previous else None

        updated = await db.task.update(
            where={"id": task_id},
            data={
                "title": data.title,
                "description": data.description,
                "priority": data.priority,
                "status": data.status,
                "due_date": data.due_date,
                "assigneeId": data.assignee_id
            },
            include={"assignee": True, "kanbans": True}
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada.")

        try:
            project_id = getattr(getattr(updated, "kanbans", None), "project_id", None)
            if project_id:
                await db.taskactivity.create(
                    data={
                        "taskId": updated.id,
                        "projectId": project_id,
                        "actorId": current_user.id,
                        "action": "updated",
                        "taskTitle": updated.title,
                        "status": updated.status,
                    }
                )
        except Exception as log_err:
            logger.warning(f"Falha ao registrar atividade de atualização da tarefa {task_id}: {log_err}")

        if data.assignee_id and data.assignee_id != previous_assignee_id:
            try:
                project_id = getattr(getattr(updated, "kanbans", None), "project_id", None)
                actor_name = current_user.full_name or current_user.email
                await db.notification.create(
                    data={
                        "userId": data.assignee_id,
                        "title": "Nova tarefa atribuída",
                        "message": f"{actor_name} atribuiu você à tarefa \"{updated.title}\".",
                        "type": "task_assigned",
                        "link": f"/projetos/{project_id}" if project_id else "/projetos",
                    }
                )
            except Exception as notif_err:
                logger.warning(f"Falha ao criar notificação de assign da tarefa {task_id}: {notif_err}")
            
        return {
            "id": updated.id,
            "kanban_id": updated.kanban_id,
            "title": updated.title,
            "description": updated.description,
            "status": updated.status,
            "priority": updated.priority,
            "due_date": str(updated.due_date) if updated.due_date else None,
            "assignee_id": updated.assigneeId,
            "assignee": {
                "id": updated.assignee.id,
                "email": updated.assignee.email,
                "first_name": updated.assignee.firstName,
                "last_name": updated.assignee.lastName,
                "full_name": f"{updated.assignee.firstName} {updated.assignee.lastName}".strip(),
                "avatar_url": updated.assignee.avatarUrl or updated.assignee.defaultAvatar
            } if updated.assignee else None,
            "created_at": str(updated.createdAt) if updated.createdAt else None,
            "updated_at": str(updated.updatedAt) if updated.updatedAt else None
        }
    except Exception as e:
        logger.error(f"Erro ao atualizar tarefa {task_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao atualizar tarefa: {str(e)}"
        )

@router.patch("/{task_id}/status")
async def update_task_status(
    task_id: str,
    data: TaskStatusUpdate,
    current_user: UserResponse = Depends(get_current_user),
):
    """
    Atualiza apenas o status de uma tarefa.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
        
    try:
        previous = await db.task.find_unique(where={"id": task_id})
        previous_assignee_id = previous.assigneeId if previous else None

        updated = await db.task.update(
            where={"id": task_id},
            data={"status": data.status},
            include={"kanbans": True},
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada.")

        try:
            project_id = getattr(getattr(updated, "kanbans", None), "project_id", None)
            if project_id:
                await db.taskactivity.create(
                    data={
                        "taskId": updated.id,
                        "projectId": project_id,
                        "actorId": current_user.id,
                        "action": "status_changed",
                        "taskTitle": updated.title,
                        "status": updated.status,
                    }
                )
        except Exception as log_err:
            logger.warning(f"Falha ao registrar atividade de status da tarefa {task_id}: {log_err}")
            
        return {"message": "Status atualizado com sucesso."}
    except Exception as e:
        logger.error(f"Erro ao atualizar status da tarefa {task_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao atualizar status: {str(e)}"
        )

@router.delete("/{task_id}")
async def delete_task(
    task_id: str,
    current_user: UserResponse = Depends(get_current_user),
):
    """
    Exclui uma tarefa.
    """
    if db is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Banco de dados não conectado."
        )
        
    try:
        existing = await db.task.find_unique(
            where={"id": task_id},
            include={"kanbans": True},
        )
        await db.task.delete(where={"id": task_id})
        if existing:
            try:
                project_id = getattr(getattr(existing, "kanbans", None), "project_id", None)
                if project_id:
                    await db.taskactivity.create(
                        data={
                            "taskId": existing.id,
                            "projectId": project_id,
                            "actorId": current_user.id,
                            "action": "deleted",
                            "taskTitle": existing.title,
                            "status": existing.status,
                        }
                    )
            except Exception as log_err:
                logger.warning(f"Falha ao registrar atividade de exclusão da tarefa {task_id}: {log_err}")
        return {"message": "Tarefa excluída com sucesso."}
    except Exception as e:
        logger.error(f"Erro ao excluir tarefa {task_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao excluir tarefa: {str(e)}"
        )
