import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException

from ..core.auth import assert_app_owner, get_current_user_id
from ..schemas.chatbot import ChatRequest, ChatResponse
from ..services.chatbot_service import generate_demo_chat_response

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/chatbot", response_model=ChatResponse)
async def chatbot_handler(request: ChatRequest, user_id: int = Depends(get_current_user_id)):
    # Authorise before touching the LLM: the app must belong to the caller.
    await asyncio.to_thread(assert_app_owner, request.app_id, user_id)
    try:
        # Run blocking LLM + RAG pipeline in a thread to avoid blocking the event loop
        return await asyncio.to_thread(generate_demo_chat_response, request.app_id, request.question)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Chatbot request failed (app_id=%s)", request.app_id)
        raise HTTPException(status_code=500, detail="Chatbot request failed") from None


@router.get("/chat/sessions/{session_id}")
async def get_chat_session(session_id: str, user_id: int = Depends(get_current_user_id)):
    # The chatbot is stateless; kept so existing clients get an empty history, not a 404.
    return {"session_id": session_id, "messages": []}
