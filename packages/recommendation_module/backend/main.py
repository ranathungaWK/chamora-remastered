import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.routes.chatbot_routes import router as chatbot_router
from app.routes.dashboard_routes import router as dashboard_router
from app.routes.recommendation_routes import router as recommendation_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")

app = FastAPI(title=settings.APP_NAME)

# "*" together with credentials is both invalid per the CORS spec and unsafe.
_origins = [
    o.strip()
    for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")
    if o.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/health")
def health():
    return {"status": "ok", "app_name": settings.APP_NAME}


app.include_router(chatbot_router, prefix="/api/v1")
app.include_router(recommendation_router, prefix="/api/v1")
app.include_router(dashboard_router)
