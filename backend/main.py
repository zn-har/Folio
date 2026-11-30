import asyncio
from contextlib import asynccontextmanager
from http import HTTPStatus

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse

from . import auth, integrations, portal, proposals, work, workspace
from .core import ROOT, initialize

load_dotenv(ROOT / ".env")


@asynccontextmanager
async def lifespan(app):
    await asyncio.to_thread(initialize)
    stop = asyncio.Event()
    task = asyncio.create_task(integrations.reminder_loop(stop)) if integrations.email_configured() else None
    try:
        yield
    finally:
        stop.set()
        if task:
            await task


app = FastAPI(title="Folio API", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url="/api/openapi.json", max_body_size=1024 * 1024)


def api_error(status, message=None, headers=None):
    return JSONResponse({"statusCode": status, "statusMessage": message or HTTPStatus(status).phrase},
                        status_code=status, headers=headers)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return api_error(exc.status_code, exc.detail, exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    return api_error(400)


@app.middleware("http")
async def protect_request(request: Request, call_next):
    if request.url.path == "/api/upload" and request.method == "POST":
        limit = portal.MAX_UPLOAD + 8192
        size = request.headers.get("content-length", "")
        if not size.isascii() or not size.isdecimal() or len(size) > 12 or int(size) > limit:
            response = api_error(413, "Choose a file up to 5 MB")
        else:
            response = await call_next(request)
    else:
        response = await call_next(request)
    response.headers.update({
        "X-Frame-Options": "DENY",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    })
    return response


for module in (auth, workspace, work, portal, proposals, integrations):
    app.include_router(module.router, prefix="/api")

@app.get("/api/{path:path}", include_in_schema=False)
def unknown_api(path: str):
    return api_error(404)


public = ROOT / ".output" / "public"


@app.get("/{client_name}", include_in_schema=False)
def portal_page(client_name: str):
    index = public / "index.html"
    if not index.is_file():
        return api_error(404)
    return FileResponse(index)


app.frontend("/", directory=public, fallback="index.html", check_dir=False)
