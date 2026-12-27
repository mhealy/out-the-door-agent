"""Narrow JSON adapter for the portable garage's isolated Python worker.

Only the stateless buyer models and deterministic services ship in that worker.
There is no HTTP client, database, agent or model provider on this path.
"""

import json
from datetime import UTC, datetime

from pydantic import ValidationError

from app.domain.buyer import CompareRequest, ReadRequest
from app.domain.contract import ContractRequest
from app.domain.financing import DiscountRequest, Loan, LoanComparison, MonthlyLimit
from app.domain.trade import TradeRequest
from app.services.buyer import compare
from app.services.contract import check_contract
from app.services.financing import (
    check_discount,
    compare_loans,
    plan_payments,
    price_limits,
)
from app.services.quote_text import read_local
from app.services.trade import compare_trade


def dispatch(path: str, payload: str) -> str:
    """Run a fixed operation on data. Never interpret user text as code."""
    try:
        body = json.loads(payload)
        if path == "/buyer/read":
            message = ReadRequest.model_validate(body)
            if message.mode != "local":
                return json.dumps({"error": "Only local reading is available."})
            result = read_local(message.text)
        elif path == "/buyer/compare":
            request = CompareRequest.model_validate(body)
            result = compare(request, today=datetime.now(UTC).date())
        elif path == "/buyer/finance":
            result = plan_payments(Loan.model_validate(body))
        elif path == "/buyer/finance/limit":
            result = price_limits(MonthlyLimit.model_validate(body))
        elif path == "/buyer/finance/discount":
            result = check_discount(DiscountRequest.model_validate(body))
        elif path == "/buyer/finance/trade":
            result = compare_trade(TradeRequest.model_validate(body))
        elif path == "/buyer/finance/contract":
            result = check_contract(ContractRequest.model_validate(body))
        elif path == "/buyer/finance/compare":
            rows = compare_loans(LoanComparison.model_validate(body))
            return json.dumps({"data": [row.model_dump(mode="json") for row in rows]})
        else:
            return json.dumps({"error": "This action needs the server edition."})
        return json.dumps({"data": result.model_dump(mode="json")})
    except ValidationError as exc:
        issue = exc.errors(include_url=False, include_input=False)[0]
        return json.dumps({"error": issue["msg"].removeprefix("Value error, ")})
    except json.JSONDecodeError:
        return json.dumps({"error": "Could not read these details."})
