import json
from typing import Dict, Any, List

import pandas as pd

from ai_engine.coo_core import COOCore


def _base_bundle() -> Dict[str, Any]:
    entry_df = pd.DataFrame(
        [
            {"Date": "2026-01-01", "Product": "CYAN INK", "Qty": 100, "Type": "IN", "Rate": 10, "Party": "A TRADERS", "Location": "Udhana"},
            {"Date": "2026-01-02", "Product": "CYAN INK", "Qty": 20, "Type": "OUT", "Rate": 10, "Party": "A TRADERS", "Location": "Udhana"},
            {"Date": "2026-01-03", "Product": "MAGENTA INK", "Qty": 30, "Type": "OUT", "Rate": 12, "Party": "A. TRADERS", "Location": "Sachin"},
        ]
    )
    ink_df = pd.DataFrame(
        [
            {"Item": "CYAN INK", "Current Stock": 50, "Location": "Udhana"},
            {"Item": "MAGENTA INK", "Current Stock": 40, "Location": "Sachin"},
        ]
    )
    fix_df = pd.DataFrame([{"source_party": "A. TRADERS", "target_party": "A TRADERS"}])

    return {
        "sheets": {
            "TRANSACTION": [
                {
                    "name": "Entry",
                    "df": entry_df,
                    "mapping": {
                        "date": "Date",
                        "product": "Product",
                        "quantity": "Qty",
                        "type": "Type",
                        "price": "Rate",
                        "customer": "Party",
                        "location": "Location",
                    },
                }
            ],
            "INVENTORY_REFERENCE": [{"name": "INK_DATA", "df": ink_df, "mapping": {"product": "Item", "stock": "Current Stock", "location": "Location"}}],
            "FIX_DATA": [{"name": "FIX-DATA", "df": fix_df, "mapping": {"source_party": "source_party", "target_party": "target_party"}}],
            "PRODUCT_MASTER": [],
            "CUSTOMER": [],
            "ANALYTICS_REFERENCE": [],
            "IGNORE": [],
        },
        "confidence_score": 95,
        "report": [],
        "warnings": [],
    }


def _run_case(name: str, bundle: Dict[str, Any]) -> Dict[str, Any]:
    try:
        result = COOCore(bundle).process()
        checks = result.get("consistency_checks", [])
        passed = all(bool(c.get("passed")) for c in checks) if checks else False
        return {
            "name": name,
            "status": "PASS" if passed else "FAIL",
            "checks": checks,
            "quality_score": result.get("confidence_score"),
            "issues": [m for m in result.get("data_quality_report", []) if any(t in str(m).lower() for t in ["unknown", "missing", "skipped", "dropped", "failed"])],
        }
    except Exception as exc:
        return {"name": name, "status": "ERROR", "error": str(exc)}


def main() -> None:
    base = _base_bundle()

    edge_cases: List[Dict[str, Any]] = []
    edge_cases.append({"name": "baseline", "bundle": base})

    missing_location = _base_bundle()
    missing_location["sheets"]["TRANSACTION"][0]["df"] = missing_location["sheets"]["TRANSACTION"][0]["df"].drop(columns=["Location"])
    missing_location["sheets"]["TRANSACTION"][0]["mapping"]["location"] = None
    edge_cases.append({"name": "missing_location", "bundle": missing_location})

    unknown_type = _base_bundle()
    unknown_type["sheets"]["TRANSACTION"][0]["df"]["Type"] = "UNKNOWN_TYPE"
    edge_cases.append({"name": "unknown_transaction_type", "bundle": unknown_type})

    duplicate_rows = _base_bundle()
    tx = duplicate_rows["sheets"]["TRANSACTION"][0]["df"]
    duplicate_rows["sheets"]["TRANSACTION"][0]["df"] = pd.concat([tx, tx.iloc[[0]]], ignore_index=True)
    edge_cases.append({"name": "duplicate_rows", "bundle": duplicate_rows})

    negative_qty = _base_bundle()
    negative_qty["sheets"]["TRANSACTION"][0]["df"]["Qty"] = [100, -20, -30]
    edge_cases.append({"name": "negative_quantities", "bundle": negative_qty})

    empty_sheet = _base_bundle()
    empty_sheet["sheets"]["TRANSACTION"][0]["df"] = pd.DataFrame(columns=["Date", "Product", "Qty", "Type", "Rate", "Party", "Location"])
    edge_cases.append({"name": "empty_transaction_sheet", "bundle": empty_sheet})

    results = [_run_case(case["name"], case["bundle"]) for case in edge_cases]
    pass_count = sum(1 for r in results if r.get("status") == "PASS")
    scored_cases = [r for r in results if r.get("status") in {"PASS", "FAIL"}]
    total_scored = len(scored_cases)
    correctness_score = round((pass_count / total_scored) * 100.0, 2) if total_scored else 0.0

    report = {
        "validation_results": results,
        "summary": {
            "total_cases": len(results),
            "passed": pass_count,
            "failed": sum(1 for r in results if r.get("status") == "FAIL"),
            "errors": sum(1 for r in results if r.get("status") == "ERROR"),
            "system_correctness_score": correctness_score,
        },
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
