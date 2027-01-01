"""Exercise a structured worksheet without a model or provider account."""

from datetime import date
from decimal import Decimal

import pytest

from app.domain.buyer import CompareRequest, Offer
from app.domain.message import DealerMessage
from app.providers.quote_extraction import QuoteExtractorOutput
from app.services.buyer import compare
from app.services.evidence_validation import EvidenceValidationError
from app.services.quote_reader import from_extraction
from app.services.quote_text import read_local


def worksheet(price, total, *, swapped=False, cropped=False):
    before, after = "26,700.00", "29,400.00"
    rows = [
        ("selling_price", price.format(before)),
        ("dealer_fees", "Doc Fee 225.00"),
        ("government_fees", "Sales tax 2,325.00"),
        ("government_fees", "Title 150.00"),
        ("claimed_otd", total.format(after)),
        ("trade_required", "No trade required."),
        ("financing_required", "No financing required."),
        ("explicit_no_addons_statement", "No required add-ons."),
    ]
    message = DealerMessage(
        id="reply",
        dealer_id="seller",
        body="\n".join(line for _, line in rows),
        source_provider="buyer",
        received_at="2027-02-15T09:00:00Z",
    )
    if cropped:
        rows[0] = ("selling_price", before)
        rows[4] = ("claimed_otd", after)
    if swapped:
        rows[0], rows[4] = ("selling_price", rows[4][1]), ("claimed_otd", rows[0][1])
        before, after = after, before
    citations = [
        {"id": str(i), "field_name": field, "excerpt": line}
        for i, (field, line) in enumerate(rows)
    ]
    return message, QuoteExtractorOutput.model_validate(
        {
            "extraction": {
                "selling_price": before.replace(",", ""),
                "claimed_otd": after.replace(",", ""),
                "dealer_fees": [
                    {"name": "Doc fee", "amount": "225", "evidence_id": "1"}
                ],
                "government_fees": [
                    {"name": "Sales tax", "amount": "2325", "evidence_id": "2"},
                    {"name": "Title", "amount": "150", "evidence_id": "3"},
                ],
                "trade_required": False,
                "financing_required": False,
                "explicit_no_addons_statement": True,
                "evidence_ids": [c["id"] for c in citations],
                "extraction_confidence": 1,
            },
            "evidence": citations,
        }
    )


def check(quote, **changes):
    reviewed = quote.model_copy(update={"reviewed": True, **changes})
    request = CompareRequest(offers=[Offer(id="car", quote=reviewed)])
    return compare(request, today=date(2027, 2, 16)).results[0]


@pytest.mark.parametrize("cropped", [False, True])
@pytest.mark.parametrize(
    ("price", "total"),
    [
        ("Cash Sale Price {}", "Total cash price {}"),
        ("Price {}", "Grand total {}"),
        ("Your Price\n{}", "Total\n\n{}"),
        ("{} Price", "{} Grand total"),
        ("Price .... {}", "5. Total .... {}"),
    ],
)
def test_a_transposition_has_all_the_digits_but_the_wrong_roles(price, total, cropped):
    message, output = worksheet(price, total, swapped=True, cropped=cropped)
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    quote = read_local(message.body).quote
    checked = check(quote, selling_price=Decimal(29400), claimed_otd=Decimal(26700))
    assert "claimed_otd" not in checked.evidence
    assert "selling_price" not in checked.evidence
    assert checked.rank is None


@pytest.mark.parametrize("cropped", [False, True])
@pytest.mark.parametrize(
    "total",
    ["Total cash price {}", "Grand total {}", "Total\n{}", "{} Grand Total"],
)
def test_keep_supported_lines_but_require_a_buyer_to_confirm_a_generic_total(
    total, cropped
):
    message, output = worksheet("Cash Sale Price {}", total, cropped=cropped)
    draft = from_extraction(message, output)
    assert draft.quote.source == message.body
    assert draft.quote.selling_price == 26700
    assert [c.amount for c in draft.quote.charges] == [225, 2325, 150]
    assert draft.quote.claimed_otd is None
    assert "claimed_otd" not in draft.evidence
    assert draft.notes and "29,400.00" in " ".join(draft.fine_print)
    result = check(draft.quote)
    assert result.written_lines.printed == result.written_lines.sum == 29400
    assert result.rank is None
    assert check(draft.quote, claimed_otd=Decimal(29400)).rank == 1


@pytest.mark.parametrize("cropped", [False, True])
def test_unsupported_selling_price_cannot_be_cited_from_mileage(cropped):
    message, output = worksheet(
        "{} miles on the odometer", "Out the door {}", cropped=cropped
    )
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.omitted_fields == ["selling_price"]
    assert draft.quote.selling_price is None
    assert draft.quote.claimed_otd == 29400
    assert "selling_price" not in draft.evidence
    assert check(draft.quote, selling_price=Decimal(26700)).rank is None


def test_an_explicit_out_the_door_price_keeps_its_role_and_evidence():
    message, output = worksheet("Cash Sale Price {}", "Out the door {}")
    draft = from_extraction(message, output)
    assert draft.evidence["claimed_otd"] == "Out the door 29,400.00"
    assert not draft.quote.reviewed
    assert check(draft.quote).rank == 1


@pytest.mark.parametrize(
    "label",
    [
        "Subtotal",
        "Vehicle subtotal",
        "Taxable sub total",
        "Balance due",
        "Balance",
        "Amount due",
        "Total due",
        "Net difference",
        "Amount financed",
    ],
)
def test_a_partial_or_net_balance_is_never_the_full_price_even_if_it_adds_up(label):
    message, output = worksheet("Cash Sale Price {}", label + " {}", cropped=True)
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    quote = read_local(message.body).quote
    assert check(quote, claimed_otd=Decimal(29400)).rank is None


@pytest.mark.parametrize(
    "label", ["Quoted total", "Your figure", "The figure on page two"]
)
def test_unclear_labels_never_let_the_model_confirm_full_price(label):
    message, output = worksheet("Cash Sale Price {}", label + " {}")
    draft = from_extraction(message, output)
    assert draft.quote.selling_price == 26700
    assert draft.quote.claimed_otd is None
    assert draft.notes and "29,400.00" in " ".join(draft.fine_print)
    assert check(draft.quote).rank is None


@pytest.mark.parametrize("cropped", [False, True])
@pytest.mark.parametrize("field", ["selling_price", "claimed_otd"])
def test_chat_inspection_cannot_be_cited_as_a_price(field, cropped):
    fee = "[1:20 PM] Route 27 Auto: Inspection {}"
    message, output = worksheet(
        fee if field == "selling_price" else "Selling price {}",
        fee if field == "claimed_otd" else "Cash OTD {}",
        cropped=cropped,
    )
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.omitted_fields == [field]
    assert getattr(draft.quote, field) is None
    assert check(draft.quote).rank is None


@pytest.mark.parametrize("cropped", [False, True])
@pytest.mark.parametrize("line", ["Re: Quote QT-225", "Re: BX-225\nCredit check done."])
def test_a_dealer_fee_cannot_be_proved_by_a_matching_reference(line, cropped):
    message, output = worksheet("Selling price {}", "Cash OTD {}")
    message = message.model_copy(
        update={"body": message.body.replace("Doc Fee 225.00", line)}
    )
    output.evidence[1].excerpt = "225" if cropped else line
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.omitted_fields == ["dealer_fees"]
    assert len(draft.quote.charges) == 2 and draft.quote.claimed_otd == 29400
    assert check(draft.quote).rank is None


@pytest.mark.parametrize(
    "line", ["Doc fee 225.00-", "225.00-\tDoc fee", "Doc fee 225.00−"]
)
def test_a_positive_fee_suggestion_cannot_crop_the_minus_from_a_cell(line):
    message, output = worksheet("Selling price {}", "Cash OTD {}")
    message = message.model_copy(
        update={"body": message.body.replace("Doc Fee 225.00", line)}
    )
    output.evidence[1].excerpt = "225.00"
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    draft = from_extraction(message, output, keep_supported_fields=True)
    assert draft.omitted_fields == ["dealer_fees"]
    assert len(draft.quote.charges) == 2 and check(draft.quote).rank is None


STATED_TOTALS = [
    "${} total OTD",
    "{} total out-the-door",
    "TOTAL OUT THE DOOR (cash) ........ ${}",
    "OTD (Cash): {}",
]


@pytest.mark.parametrize("total", STATED_TOTALS)
@pytest.mark.parametrize("cropped", [False, True])
def test_keep_explicit_otd_rows_in_local_and_cited_worksheets(total, cropped):
    message, output = worksheet("Selling price {}", total, cropped=cropped)
    label = total.format("29,400.00")
    local = read_local(message.body)
    assert local.evidence.get("claimed_otd") == label
    for draft in (
        local,
        from_extraction(message, output),
        from_extraction(message, output, keep_supported_fields=True),
    ):
        assert draft.quote.claimed_otd == 29400
        assert draft.quote.selling_price == 26700
        assert not draft.quote.reviewed
        assert "29,400.00" in draft.evidence["claimed_otd"]
        result = check(draft.quote)
        assert result.rank == 1 and result.difference == 0
        assert result.evidence_locations["claimed_otd"].start == message.body.index(
            "29,400.00"
        ) - int("$" in total)


@pytest.mark.parametrize("total", STATED_TOTALS)
def test_a_real_otd_label_cannot_be_used_as_evidence_for_the_selling_price(total):
    message, output = worksheet("Selling price {}", total, swapped=True, cropped=True)
    with pytest.raises(EvidenceValidationError):
        from_extraction(message, output)
    partial = from_extraction(message, output, keep_supported_fields=True)
    assert partial.quote.claimed_otd is partial.quote.selling_price is None
    assert check(partial.quote).rank is None


@pytest.mark.parametrize(
    "total",
    [
        "Target: ${} total OTD",
        "Customer offered ${} total OTD",
        "You requested a total out the door (cash) ${}",
        "Estimated total out the door (cash) ${}",
        "Total out the door (cash) ${} plus inspection",
        "Total out the door (cash) ${} after your trade.",
        "${} total OTD excluding registration",
        "${} total OTD for payment purposes only, plus sales tax",
        "${} total OTD if approved.",
        "${} total OTD\nThe price requires financing.",
        "${} total OTD\nWe can do 31,100 out the door.",
        "Monthly payment ${} total OTD",
    ],
)
def test_do_not_promote_qualified_ambiguous_or_conflicting_totals(total):
    message, output = worksheet("Selling price {}", total, cropped=True)
    assert check(read_local(message.body).quote).rank is None
    try:
        draft = from_extraction(message, output, keep_supported_fields=True)
    except EvidenceValidationError as error:
        # A buyer bid can disqualify the entire worksheet.
        assert "No supported amounts remain" in str(error)
    else:
        result = check(draft.quote)
        assert result.rank is None
        assert result.budget_remaining is None


@pytest.mark.parametrize(
    "note",
    [
        "We can do $31,400 total OTD.",
        "We are at $31,400 total OTD for this car.",
        "Our new TOTAL OTD (cash) is $31,400.",
        "Total OTD (cash) $31,400 today.",
        "Today: $31,400 total OTD",
    ],
)
def test_a_price_in_prose_can_contradict_a_worksheet_even_when_it_cannot_fill_a_field(
    note,
):
    message, output = worksheet("Selling price {}", "Out the door ${}")
    message.body += "\n" + note
    for draft in (
        read_local(message.body),
        from_extraction(message, output, keep_supported_fields=True),
    ):
        checked = check(draft.quote)
        assert checked.rank is checked.budget_remaining is None
        conflict = next(i for i in checked.issues if i.code == "price_conflict")
        assert "$31,400.00" in conflict.detail and "$29,400.00" in conflict.detail
        assert any(note in excerpt for excerpt in conflict.excerpts)
