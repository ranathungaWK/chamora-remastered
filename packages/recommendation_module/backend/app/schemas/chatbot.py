from typing import List

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    app_id: str = Field(..., min_length=1, max_length=20, pattern=r"^\d+$")
    question: str = Field(..., min_length=1, max_length=2000)
    # session_id removed for stateless chatbot


class ChatResponse(BaseModel):
    answer: str
    mode: str
    sources: List[str] = []
