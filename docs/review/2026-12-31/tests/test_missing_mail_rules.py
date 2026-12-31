"""Four rules of the mail server that no test guards today (G55). The tests pass on b36b7f0, and each fails without its rule.

Copy this file to backend/tests/integration/ and run:  python -m pytest -q tests/integration/test_missing_mail_rules.py
"""

import pytest

from app.shopping_admin import main
from tests.integration.test_shopping_mail import ACCOUNT, MAIL, approve, bind, mailbox, preview  # noqa: F401


@pytest.mark.parametrize("action", ["pause", "stop"])
def test_no_new_preview_while_outreach_is_paused_or_ended(mailbox, action):
    client, provider, *_ = mailbox
    bind(client)
    assert client.post("/shopping/control", json={**ACCOUNT, "action": action}).is_success

    assert client.post("/shopping/prepare", json=MAIL).status_code == 409
    assert len(provider.accepted) == 0


def test_a_letter_that_may_be_out_cannot_be_discarded(mailbox):
    client, provider, *_ = mailbox
    bind(client)
    provider.problem = "timeout"
    ticket = preview(client)
    assert approve(client, ticket).json()["status"] == "unknown"

    # Discarding it would free this dealer for a second letter.
    answer = client.post("/shopping/resolve", json={**ACCOUNT, "id": ticket["id"], "decision": "discard"})

    assert answer.status_code == 409
    assert client.post("/shopping/prepare", json=MAIL).status_code == 409


def test_one_purchase_writes_to_at_most_25_dealers(mailbox):
    client, *_ = mailbox
    bind(client)

    codes = [client.post("/shopping/prepare", json={**MAIL, "listing_id": f"car-{n}", "recipient": f"sales{n}@dealer.example"}).status_code for n in range(26)]

    assert codes == [200] * 25 + [409]


def test_the_send_history_cannot_be_erased_while_outreach_is_active(mailbox):
    client, _, settings, sessions, _ = mailbox
    bind(client)
    settings.shopping_enabled = False

    assert main(["erase", "--confirm-purchase", ACCOUNT["purchase_id"]], config=settings, sessions=sessions) == 1
