from typing import Optional
from pydantic import BaseModel, Field

class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="Nome do projeto")
    description: Optional[str] = Field(None, description="Descrição do projeto")

class ProjectUpdate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100, description="Nome do projeto")
    description: Optional[str] = Field(None, description="Descrição do projeto")

class ProjectDeleteRequest(BaseModel):
    confirm_name: str = Field(..., min_length=1, max_length=100)

class ProjectDeleteResponse(BaseModel):
    message: str
    warning: Optional[str] = None

class ProjectResponse(BaseModel):
    id: str
    name: str
    description: Optional[str] = None
    image_url: Optional[str] = None
    created_at: Optional[str] = None
    teams_count: Optional[int] = 0

class ProjectImageUpdateResponse(ProjectResponse):
    warning: Optional[str] = None
