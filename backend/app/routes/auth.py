import asyncio
import logging
from fastapi import APIRouter, HTTPException, Depends, Header, status
from typing import Optional
from app.database import (
    create_supabase_auth_client,
    get_supabase_client,
    get_supabase_admin_client,
    db,
)
from app.schemas.auth import (
    RegisterRequest,
    LoginRequest,
    AuthResponse,
    UserResponse,
    MessageResponse
)

logger = logging.getLogger("uvicorn")

router = APIRouter(prefix="/api/auth", tags=["Autenticação"])

async def _execute_auth_call(fn):
    """Executa uma chamada síncrona ao Supabase Auth com timeout e retry automático contra quedas de TLS/SSL."""
    try:
        return await asyncio.to_thread(fn, get_supabase_client())
    except Exception as e:
        err_msg = str(e)
        if any(keyword in err_msg for keyword in ["EOF occurred", "SSLError", "connection", "Connection reset", "broken pipe", "RemoteDisconnected"]):
            logger.warning(f"Falha de conexão/SSL com Supabase ({err_msg}). Reiniciando cliente e tentando novamente...")
            get_supabase_client(fresh=True)
            return await asyncio.to_thread(fn, get_supabase_client())
        raise

async def _execute_login_call(fn):
    """Executa login com cliente HTTP isolado para evitar cabeçalhos residuais."""
    client = create_supabase_auth_client()
    try:
        try:
            return await asyncio.to_thread(fn, client)
        except Exception as error:
            err_msg = str(error)
            if not any(
                keyword in err_msg
                for keyword in (
                    "EOF occurred",
                    "SSLError",
                    "connection",
                    "Connection reset",
                    "broken pipe",
                    "RemoteDisconnected",
                )
            ):
                raise
            logger.warning(
                "Falha temporária de conexão no login Supabase; tentando com cliente novo."
            )
            retry_client = create_supabase_auth_client()
            try:
                return await asyncio.to_thread(fn, retry_client)
            finally:
                retry_client.auth.close()
    finally:
        client.auth.close()

async def _execute_admin_call(fn):
    """Executa uma chamada síncrona ao Supabase Admin com timeout e retry automático contra quedas de TLS/SSL."""
    try:
        return await asyncio.to_thread(fn, get_supabase_admin_client())
    except Exception as e:
        err_msg = str(e)
        if any(keyword in err_msg for keyword in ["EOF occurred", "SSLError", "connection", "Connection reset", "broken pipe", "RemoteDisconnected"]):
            logger.warning(f"Falha de conexão/SSL com Supabase Admin ({err_msg}). Reiniciando cliente e tentando novamente...")
            get_supabase_admin_client(fresh=True)
            return await asyncio.to_thread(fn, get_supabase_admin_client())
        raise

def get_current_token(authorization: Optional[str] = Header(None)) -> str:
    """Extrai e valida o token Bearer do cabeçalho de autorização."""
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Cabeçalho de autorização ausente."
        )
    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Formato de token inválido. Use 'Bearer <token>'."
        )
    return parts[1]

def sanitize_user_metadata(user_metadata: Optional[dict]) -> dict:
    """Neutraliza imagens embutidas em qualquer nível dos metadados do usuário."""
    def remove_embedded_images(value):
        if isinstance(value, dict):
            return {
                key: (
                    None
                    if isinstance(item, str)
                    and item.lstrip().lower().startswith("data:image/")
                    else remove_embedded_images(item)
                )
                for key, item in value.items()
            }
        if isinstance(value, list):
            return [
                remove_embedded_images(item)
                for item in value
                if not (
                    isinstance(item, str)
                    and item.lstrip().lower().startswith("data:image/")
                )
            ]
        if isinstance(value, str) and value.lstrip().lower().startswith("data:image/"):
            return None
        return value

    return remove_embedded_images(dict(user_metadata or {}))

async def resolve_user_avatar(user_id: str, user_metadata: dict) -> tuple[str, str]:
    default_avatar = user_metadata.get("default_avatar") or "/Avatar1.svg"
    avatar_url = None
    if db is not None:
        try:
            profile = await db.user.find_unique(where={"id": user_id})
            if profile:
                avatar_url = getattr(profile, "avatarUrl", None)
                default_avatar = (
                    getattr(profile, "defaultAvatar", None) or default_avatar
                )
        except Exception as error:
            logger.warning("Não foi possível carregar a foto do perfil: %s", error)
    return avatar_url or default_avatar, default_avatar

@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(data: RegisterRequest):
    """Cadastro público desativado: usuários devem ser adicionados por um administrador."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Cadastro público desativado. Solicite acesso a um administrador.",
    )


@router.post("/sso-verify", response_model=AuthResponse)
async def sso_verify(token: str = Depends(get_current_token)):
    """
    Valida o token OAuth (Google SSO) do Supabase e verifica se o e-mail
    já está cadastrado na plataforma antes de liberar o acesso.
    """
    try:
        res = await _execute_auth_call(lambda client: client.auth.get_user(token))
        user = res.user
        if not user or not user.email:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token SSO inválido ou sem e-mail associado.",
            )

        email = user.email.strip().lower()
        db_user = None
        if db is not None:
            db_user = await db.user.find_unique(where={"email": email})
            if not db_user:
                # Remove usuário recém-criado pelo OAuth se não estiver pré-cadastrado
                try:
                    await _execute_admin_call(
                        lambda admin: admin.auth.admin.delete_user(user.id)
                    )
                except Exception as cleanup_err:
                    logger.warning(f"Não foi possível remover usuário SSO não autorizado ({email}): {cleanup_err}")
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Este Gmail não está cadastrado na plataforma. Solicite acesso a um administrador.",
                )

        meta = sanitize_user_metadata(user.user_metadata)
        first_name = (db_user.firstName if db_user else None) or meta.get("first_name") or ""
        last_name = (db_user.lastName if db_user else None) or meta.get("last_name") or ""
        full_name = (
            f"{first_name} {last_name}".strip()
            or meta.get("full_name")
            or meta.get("name")
            or email
        )
        role = (db_user.role if db_user else None) or (user.app_metadata or {}).get("role", "cliente")

        return AuthResponse(
            access_token=token,
            user=UserResponse(
                id=db_user.id if db_user else user.id,
                email=email,
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                role=role,
                avatar_url=(
                    (getattr(db_user, "avatarUrl", None) if db_user else None)
                    or (getattr(db_user, "defaultAvatar", None) if db_user else None)
                    or "/Avatar1.svg"
                ),
                created_at=str(user.created_at) if hasattr(user, "created_at") else None,
                user_metadata=meta,
                app_metadata=user.app_metadata,
            ),
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Erro na verificação SSO: {e}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Falha ao validar sessão SSO.",
        )
    if data.confirm_password is not None and data.password != data.confirm_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A confirmação de senha não confere com a senha informada."
        )

    first_name = (data.first_name or "").strip()
    last_name = (data.last_name or "").strip()

    name_val = getattr(data, "name", None)
    if not first_name and name_val:
        parts = str(name_val).strip().split(" ", 1)
        first_name = parts[0]
        last_name = parts[1] if len(parts) > 1 else ""

    if not first_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O campo nome é obrigatório."
        )

    full_name = f"{first_name} {last_name}".strip() if last_name else first_name

    try:
        # Cria o usuário via Admin para auto-confirmar o e-mail no Supabase Auth
        user_attributes = {
            "email": data.email,
            "password": data.password,
            "email_confirm": True,
            "user_metadata": {
                "first_name": first_name,
                "last_name": last_name,
                "full_name": full_name,
                "avatar_url": "/Avatar1.svg",
                "default_avatar": "/Avatar1.svg"
            },
            "app_metadata": {
                "role": "cliente"
            }
        }
        
        def _do_create(adm):
            return adm.auth.admin.create_user(user_attributes)

        created_user_res = await _execute_admin_call(_do_create)
        user = created_user_res.user

        # Salva o usuário na tabela 'users' do banco PostgreSQL via Prisma
        if db is not None:
            try:
                await db.user.upsert(
                    where={"email": data.email},
                    data={
                        "create": {
                            "id": user.id,
                            "email": data.email,
                            "firstName": first_name,
                            "lastName": last_name or "",
                            "role": "cliente",
                            "avatarUrl": "/Avatar1.svg",
                            "defaultAvatar": "/Avatar1.svg"
                        },
                        "update": {
                            "firstName": first_name,
                            "lastName": last_name or ""
                        }
                    }
                )
                logger.info(f"Usuário {data.email} persistido no Prisma (tabela users) com sucesso.")
            except Exception as prisma_err:
                logger.error(f"Erro ao salvar usuário no Prisma: {prisma_err}")

        # Tenta autenticar imediatamente para retornar o token de sessão
        access_token = None
        refresh_token = None
        try:
            def _do_signin(c):
                return c.auth.sign_in_with_password({
                    "email": data.email,
                    "password": data.password
                })
            sign_in_res = await _execute_login_call(_do_signin)
            if sign_in_res.session:
                access_token = sign_in_res.session.access_token
                refresh_token = sign_in_res.session.refresh_token
        except Exception:
            pass

        role = (user.app_metadata or {}).get("role", "cliente")

        return AuthResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            user=UserResponse(
                id=user.id,
                email=user.email or data.email,
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                role=role,
                avatar_url="/Avatar1.svg",
                default_avatar="/Avatar1.svg",
                created_at=str(user.created_at) if hasattr(user, "created_at") else None,
                user_metadata=user.user_metadata,
                app_metadata=user.app_metadata
            ),
            message="Usuário cadastrado com sucesso!"
        )

    except Exception as e:
        error_msg = str(e)
        if "User already registered" in error_msg or "already exists" in error_msg:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este e-mail já está cadastrado no sistema."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao registrar usuário: {error_msg}"
        )

@router.post("/login", response_model=AuthResponse)
async def login(data: LoginRequest):
    """
    Autentica o usuário com email e senha no Supabase Auth.
    """
    try:
        def _do_login(c):
            return c.auth.sign_in_with_password({
                "email": data.email,
                "password": data.password
            })

        res = await _execute_login_call(_do_login)

        if not res.session or not res.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Credenciais inválidas ou e-mail não confirmado."
            )

        user = res.user
        original_meta = user.user_metadata or {}
        meta = sanitize_user_metadata(original_meta)
        if meta != original_meta:
            def _do_sanitize_user(admin):
                return admin.auth.admin.update_user_by_id(
                    user.id,
                    {"user_metadata": meta},
                )

            try:
                await _execute_admin_call(_do_sanitize_user)
            except Exception:
                logger.exception(
                    "Falha ao remover imagem incorporada dos metadados de autenticação."
                )
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Não foi possível corrigir os metadados do perfil. Tente novamente.",
                )

            res = await _execute_login_call(_do_login)
            if not res.session or not res.user:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Não foi possível renovar a sessão após corrigir o perfil.",
                )
            user = res.user
            meta = sanitize_user_metadata(user.user_metadata)
            if meta != (user.user_metadata or {}):
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Os metadados do perfil ainda excedem o limite de autenticação.",
                )

        first_name = meta.get("first_name")
        last_name = meta.get("last_name")
        full_name = meta.get("full_name") or (f"{first_name} {last_name}".strip() if (first_name or last_name) else None)
        role = (user.app_metadata or {}).get("role", "cliente")
        avatar_url, default_avatar = await resolve_user_avatar(user.id, meta)

        return AuthResponse(
            access_token=res.session.access_token,
            refresh_token=res.session.refresh_token,
            user=UserResponse(
                id=user.id,
                email=user.email or data.email,
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                role=role,
                avatar_url=avatar_url,
                default_avatar=default_avatar,
                created_at=str(user.created_at) if hasattr(user, "created_at") else None,
                user_metadata=meta,
                app_metadata=user.app_metadata
            ),
            message="Login realizado com sucesso!"
        )

    except HTTPException:
        raise
    except Exception as e:
        error_msg = str(e)
        logger.error(f"Erro ao efetuar login para {data.email}: {error_msg}")
        if "Invalid login credentials" in error_msg or "invalid_credentials" in error_msg:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="E-mail ou senha incorretos."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Erro ao efetuar login: {error_msg}"
        )

@router.get("/me", response_model=UserResponse)
async def get_current_user(token: str = Depends(get_current_token)):
    """
    Retorna os dados do usuário autenticado validando o token JWT no Supabase Auth.
    """
    try:
        def _do_get_user(c):
            return c.auth.get_user(token)

        user_res = await _execute_auth_call(_do_get_user)
        user = user_res.user
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Sessão expirada ou inválida."
            )

        meta = sanitize_user_metadata(user.user_metadata)
        first_name = meta.get("first_name")
        last_name = meta.get("last_name")
        full_name = meta.get("full_name") or (f"{first_name} {last_name}".strip() if (first_name or last_name) else None)
        role = (user.app_metadata or {}).get("role", "cliente")
        avatar_url, default_avatar = await resolve_user_avatar(user.id, meta)

        return UserResponse(
            id=user.id,
            email=user.email or "",
            first_name=first_name,
            last_name=last_name,
            full_name=full_name,
            role=role,
            avatar_url=avatar_url,
            default_avatar=default_avatar,
            created_at=str(user.created_at) if hasattr(user, "created_at") else None,
            user_metadata=meta,
            app_metadata=user.app_metadata
        )

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Token inválido: {str(e)}"
        )

@router.post("/logout", response_model=MessageResponse)
async def logout(token: str = Depends(get_current_token)):
    """
    Encerra a sessão ativa do usuário no Supabase.
    """
    try:
        def _do_sign_out(c):
            return c.auth.sign_out(token)
        await _execute_auth_call(_do_sign_out)
        return MessageResponse(message="Sessão encerrada com sucesso.")
    except Exception as e:
        return MessageResponse(message="Logout concluído.", success=True)

@router.get("/health", response_model=dict)
async def health_check():
    """
    Verifica a saúde da API e a conectividade com o Supabase.
    """
    try:
        def _check_admin(adm):
            return adm.auth.admin.list_users()
        users = await _execute_admin_call(_check_admin)
        return {
            "status": "healthy",
            "supabase_connection": "connected",
            "total_users": len(users)
        }
    except Exception as e:
        return {
            "status": "degraded",
            "supabase_connection": f"error: {str(e)}"
        }
