from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    """Application settings loaded from OTD_-prefixed environment variables."""

    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_prefix="OTD_",
        extra="ignore",
    )

    app_name: str = "OutTheDoor API"
    environment: str = "development"
    demo_mode: Literal["sample", "live"] = "sample"
    database_url: str = "sqlite:///./out_the_door.db"
    langgraph_checkpoint_path: Path = Path("./out_the_door_checkpoints.db")
    cors_origins: list[str] = ["http://localhost:5173"]
    quote_extraction_model: str = "gpt-5.4-mini"
    followup_drafting_model: str = "gpt-5.6"
    research_synthesis_model: str = "gpt-5.6"
    openai_api_key: SecretStr | None = None
    # Read-only inventory is independent of the guided demo and any model.
    inventory_csv: str = ""
    inventory_allow_save: bool = False
    autodev_enabled: bool = False
    autodev_api_key: SecretStr | None = None
    autodev_monthly_limit: int = Field(default=0, ge=0, le=1000)
    # One owner-operated, dedicated shopping account. A separate switch
    # enables SMTP. The guided demo never reads these settings.
    shopping_enabled: bool = False
    shopping_send_enabled: bool = False
    shopping_access_key: SecretStr | None = None
    shopping_address: str = ""
    shopping_password: SecretStr | None = None
    shopping_imap_host: str = ""
    shopping_imap_port: int = Field(default=993, ge=1, le=65535)
    shopping_smtp_host: str = ""
    shopping_smtp_port: int = Field(default=465, ge=1, le=65535)

    @property
    def autodev_available(self) -> bool:
        return bool(
            self.autodev_enabled
            and self.autodev_monthly_limit
            and self.autodev_api_key
            and self.autodev_api_key.get_secret_value().strip()
        )

    @property
    def ai_available(self) -> bool:
        return bool(
            self.openai_api_key and self.openai_api_key.get_secret_value().strip()
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
