import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import WebSocket
from sqlalchemy.orm import Session
from app.models import AuditLog, Notification


class ConnectionManager:
    """Manages active WebSocket clients for live multi-portal synchronization."""

    def __init__(self) -> None:
        self.active_connections: List[WebSocket] = []
        self.sync_version: int = 1
        self.last_event: str = "INIT"
        self.last_updated_at: str = datetime.now(timezone.utc).isoformat()

    def bump_sync(self, event_type: str = "SERVER_SYNC") -> None:
        if event_type not in ("USER_LOGIN", "PASSWORD_CHANGED"):
            self.sync_version += 1
            self.last_event = event_type
            self.last_updated_at = datetime.now(timezone.utc).isoformat()

    def get_sync_snapshot(self) -> Dict[str, Any]:
        return {
            "version": self.sync_version,
            "last_event": self.last_event,
            "updated_at": self.last_updated_at,
        }

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast_event(
        self,
        event_type: str,
        payload: Dict[str, Any],
        target_roles: Optional[List[str]] = None,
    ) -> None:
        self.bump_sync(event_type)
        message = json.dumps(
            {
                "event": event_type,
                "payload": payload,
                "target_roles": target_roles or ["ALL"],
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        stale: List[WebSocket] = []
        for connection in list(self.active_connections):
            try:
                await connection.send_text(message)
            except Exception:
                stale.append(connection)
        for conn in stale:
            self.disconnect(conn)


ws_manager = ConnectionManager()


def record_audit_and_notification(
    db: Session,
    actor_id: Optional[int],
    actor_email: str,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: str,
    details: Optional[Dict[str, Any]] = None,
    notify_role: Optional[str] = None,
    notify_user_id: Optional[int] = None,
    notify_title: Optional[str] = None,
    notify_message: Optional[str] = None,
    link_tab: Optional[str] = None,
    recipient_email: Optional[str] = None,
    recipient_name: Optional[str] = None,
    event_type_override: Optional[str] = None,
    cta_hint: Optional[str] = None,
) -> Optional[Notification]:
    audit = AuditLog(
        user_id=actor_id,
        actor_email=actor_email,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=details or {},
    )
    db.add(audit)

    notification: Optional[Notification] = None
    if notify_title and notify_message:
        from app.messaging_service import dispatch_automated_message

        notification = dispatch_automated_message(
            db=db,
            event_type=event_type_override or action,
            title=notify_title,
            message=notify_message,
            notify_role=notify_role,
            notify_user_id=notify_user_id,
            recipient_email=recipient_email,
            recipient_name=recipient_name,
            link_tab=link_tab,
            entity_type=entity_type,
            entity_id=str(entity_id),
            cta_hint=cta_hint,
            commit=False,
        )

    db.commit()
    ws_manager.bump_sync(action)
    if notification:
        db.refresh(notification)
    return notification
