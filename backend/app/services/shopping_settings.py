"""Offline, value-free checks shared by the owner CLI and the mailbox API."""

from dataclasses import dataclass

from app.config import Settings
from app.domain.shopping import valid_address, valid_host


@dataclass(frozen=True)
class MailReadiness:
    enabled: bool
    can_submit: bool
    issues: dict[str, str]

    @property
    def mode(self) -> str:
        if not self.enabled:
            return "off"
        return "approval-required" if self.can_submit else "read-only"


def mail_readiness(config: Settings) -> MailReadiness:
    """Validate the settings locally. Never connect, authenticate or echo values."""
    key = (
        config.shopping_access_key.get_secret_value()
        if config.shopping_access_key
        else ""
    )
    password = (
        config.shopping_password.get_secret_value() if config.shopping_password else ""
    )
    external = (config.openai_api_key, config.autodev_api_key)
    issues = {}
    if not config.shopping_enabled:
        issues["OTD_SHOPPING_ENABLED"] = "Enable only on a private installation."
    if not valid_address(config.shopping_address):
        issues["OTD_SHOPPING_ADDRESS"] = "Use one full dedicated mailbox address."
    if not password.strip() or not password.isprintable() or not password.isascii():
        issues["OTD_SHOPPING_PASSWORD"] = (
            "Supply a provider-issued app password with printable ASCII characters."
        )
    elif config.shopping_password in external:
        issues["OTD_SHOPPING_PASSWORD"] = "Use a separate provider-issued app password."
    if not (len(key) >= 32 and key.isascii() and key.isprintable() and " " not in key):
        issues["OTD_SHOPPING_ACCESS_KEY"] = (
            "Generate a random key of at least 32 printable ASCII characters without spaces."
        )
    elif config.shopping_access_key in (*external, config.shopping_password):
        issues["OTD_SHOPPING_ACCESS_KEY"] = "Generate a separate random inbox key."
    host_hint = "Use the provider hostname without a scheme, path or port."
    if not valid_host(config.shopping_imap_host):
        issues["OTD_SHOPPING_IMAP_HOST"] = host_hint

    # An incomplete optional SMTP setup must still permit IMAP and recovery.
    enabled = not issues
    if config.shopping_send_enabled and not valid_host(config.shopping_smtp_host):
        issues["OTD_SHOPPING_SMTP_HOST"] = host_hint
    return MailReadiness(enabled, config.shopping_send_enabled and not issues, issues)
