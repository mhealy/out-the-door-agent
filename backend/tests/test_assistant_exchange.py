"""The local handoff only holds proposals. Buyers alone open and close invitations."""

from concurrent.futures import ThreadPoolExecutor

import pytest

from app.domain.inbox import InboxUpdate
from app.services.assistant_exchange import Exchange, Unavailable

REPLY = "Stock #TEST300. Please confirm by Wednesday. $30,200."
PACKET = InboxUpdate(messages=[REPLY])


def test_sender_can_only_propose_one_batch_and_receiver_can_retry_until_closed():
    inbox = Exchange()
    first = inbox.invite()
    second = inbox.invite()
    assert len({first.sender, first.receiver, second.sender, second.receiver}) == 4
    assert len(first.sender) >= 24 and len(first.receiver) >= 32
    assert first.receiver not in repr(first)
    assert first.seconds == 300
    assert inbox.collect(first.receiver) is None
    inbox.stage(first.sender, PACKET)
    assert inbox.collect(second.receiver) is None
    for _ in range(2):
        assert inbox.collect(first.receiver) == PACKET
    with pytest.raises(Unavailable):
        inbox.stage(first.sender, InboxUpdate(messages=["replacement"]))
    with pytest.raises(Unavailable):
        inbox.stage(first.receiver, PACKET)
    with pytest.raises(Unavailable):
        inbox.collect(first.sender)
    inbox.close(first.sender)
    assert inbox.collect(first.receiver) == PACKET
    inbox.close(first.receiver)
    inbox.close(first.receiver)
    with pytest.raises(Unavailable):
        inbox.collect(first.receiver)
    inbox.stage(second.sender, PACKET)
    assert inbox.collect(second.receiver) == PACKET


def test_capacity_and_expiration_apply_to_both_pending_and_staged_replies():
    now = 42.0
    inbox = Exchange(clock=lambda: now)
    a = inbox.invite()
    b = inbox.invite()
    inbox.stage(a.sender, PACKET)
    for _ in range(6):
        inbox.invite()
    with pytest.raises(Unavailable):
        inbox.invite()
    now += 299.9
    assert inbox.collect(a.receiver) == PACKET
    now = 342.0
    with pytest.raises(Unavailable):
        inbox.collect(a.receiver)
    with pytest.raises(Unavailable):
        inbox.stage(b.sender, PACKET)
    assert inbox.invite().sender not in {a.sender, b.sender}


def test_cancelling_a_waiting_invitation_releases_space_and_rejects_late_messages():
    inbox = Exchange()
    cancelled = inbox.invite()
    for _ in range(7):
        inbox.invite()
    inbox.close(cancelled.receiver)
    inbox.invite()
    with pytest.raises(Unavailable):
        inbox.stage(cancelled.sender, PACKET)
    with pytest.raises(Unavailable):
        inbox.collect(cancelled.receiver)


def test_simultaneous_submissions_cannot_replace_the_first():
    inbox = Exchange()
    invitation = inbox.invite()

    def try_delivery(index):
        try:
            inbox.stage(invitation.sender, InboxUpdate(messages=[str(index)]))
        except Unavailable:
            return None
        return str(index)

    with ThreadPoolExecutor(max_workers=8) as executor:
        delivered = [d for d in executor.map(try_delivery, range(16)) if d is not None]
    assert len(delivered) == 1
    assert inbox.collect(invitation.receiver).messages == delivered
