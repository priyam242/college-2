import re
from typing import Any, Dict, Optional, Tuple

SUPPLIER_STATE_CODE = "24"
SUPPLIER_STATE_NAME = "Gujarat"
SUPPLIER_GSTIN = "24AAEFK7650C1ZM"
DEFAULT_HSN_CODE = "8480"

GSTIN_PATTERN = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")

INDIAN_STATES: Dict[str, str] = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
}

_STATE_NAME_TO_CODE: Dict[str, str] = {v.lower(): k for k, v in INDIAN_STATES.items()}
_STATE_NAME_TO_CODE.update(
    {
        "jammu & kashmir": "01",
        "daman and diu": "26",
        "dadra and nagar haveli": "26",
        "andaman & nicobar": "35",
        "orissa": "21",
        "pondicherry": "34",
    }
)


def validate_gstin(raw_gstin: Optional[str]) -> Optional[str]:
    """Validate optional 15-character Indian GSTIN; return uppercase GSTIN or None."""
    if raw_gstin is None:
        return None
    cleaned = raw_gstin.strip().upper()
    if not cleaned:
        return None
    if not GSTIN_PATTERN.match(cleaned):
        raise ValueError(
            "Invalid GSTIN format. Must be 15 alphanumeric characters matching Indian GST rules (e.g. 24ABCDE1234F1Z5)."
        )
    state_code = cleaned[:2]
    if state_code not in INDIAN_STATES:
        raise ValueError(f"Invalid GSTIN state code '{state_code}'.")
    return cleaned


def resolve_place_of_supply(
    gstin: Optional[str] = None,
    state_code: Optional[str] = None,
    state_name: Optional[str] = None,
) -> Tuple[str, str]:
    """Derive official Indian GST Place of Supply (state_code, state_name)."""
    normalized_gstin = validate_gstin(gstin)
    if normalized_gstin:
        code = normalized_gstin[:2]
        return code, INDIAN_STATES[code]

    if state_code:
        code = state_code.strip().zfill(2)
        if code in INDIAN_STATES:
            return code, INDIAN_STATES[code]

    if state_name:
        key = state_name.strip().lower()
        if key in _STATE_NAME_TO_CODE:
            code = _STATE_NAME_TO_CODE[key]
            return code, INDIAN_STATES[code]
        # Allow passing labels like "27 - Maharashtra" or "Maharashtra (27)"
        digits = "".join(ch for ch in key[:4] if ch.isdigit())
        if len(digits) == 2 and digits in INDIAN_STATES:
            return digits, INDIAN_STATES[digits]
        for known_name, code in _STATE_NAME_TO_CODE.items():
            if known_name in key:
                return code, INDIAN_STATES[code]

    return SUPPLIER_STATE_CODE, SUPPLIER_STATE_NAME


def calculate_gst_breakdown(
    taxable_amount: float,
    place_of_supply_code: Optional[str] = SUPPLIER_STATE_CODE,
    place_of_supply_state: Optional[str] = None,
    gstin: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Compute 18% GST under HSN 8480:
    - Intra-state (Gujarat 24): CGST 9% + SGST 9%
    - Inter-state ( != 24 ): IGST 18%
    """
    code, state = resolve_place_of_supply(
        gstin=gstin,
        state_code=place_of_supply_code,
        state_name=place_of_supply_state,
    )
    taxable = round(float(taxable_amount or 0.0), 2)

    if code == SUPPLIER_STATE_CODE:
        cgst_rate = 9.0
        sgst_rate = 9.0
        igst_rate = 0.0
        cgst_inr = round(taxable * 0.09, 2)
        sgst_inr = round(taxable * 0.09, 2)
        igst_inr = 0.0
        tax_type = "INTRA_STATE_CGST_SGST"
    else:
        cgst_rate = 0.0
        sgst_rate = 0.0
        igst_rate = 18.0
        cgst_inr = 0.0
        sgst_inr = 0.0
        igst_inr = round(taxable * 0.18, 2)
        tax_type = "INTER_STATE_IGST"

    gst_total_inr = round(cgst_inr + sgst_inr + igst_inr, 2)
    total_inr = round(taxable + gst_total_inr, 2)
    return {
        "place_of_supply_code": code,
        "place_of_supply_state": state,
        "tax_type": tax_type,
        "cgst_rate": cgst_rate,
        "sgst_rate": sgst_rate,
        "igst_rate": igst_rate,
        "cgst_inr": cgst_inr,
        "sgst_inr": sgst_inr,
        "igst_inr": igst_inr,
        "gst_total_inr": gst_total_inr,
        "total_inr": total_inr,
        "hsn_code": DEFAULT_HSN_CODE,
    }
