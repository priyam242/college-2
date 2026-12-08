import math
import random
import time
from typing import Any, Dict, List, Tuple
import httpx
from app.config import settings

try:
    import numpy as np
    from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False


MATERIAL_MAP: Dict[str, Tuple[int, float, float]] = {
    "Seasoned Burma Teak": (1, 1.35, 1.0),
    "Teak Wood": (1, 1.35, 1.0),
    "Pine Wood": (0, 0.90, 0.8),
    "Mahogany Wood": (2, 1.25, 0.95),
    "Aluminium 6061": (3, 1.85, 1.25),
    "Aluminium": (3, 1.85, 1.25),
    "Cast Iron": (4, 2.15, 1.40),
    "SG Iron / Tool Steel": (5, 2.45, 1.55),
    "Epoxy / Polyurethane Board": (2, 1.45, 1.10),
}

PATTERN_TYPE_MAP: Dict[str, Tuple[int, float]] = {
    "Single Piece Pattern": (0, 0.85),
    "Split Pattern": (1, 1.15),
    "Match Plate Pattern": (2, 1.35),
    "Cope & Drag Pattern": (3, 1.45),
    "Core Box Assembly": (4, 1.25),
    "CNC Metallic Pattern": (5, 1.55),
}

COMPLEXITY_MAP: Dict[str, Tuple[int, float]] = {
    "LOW": (1, 0.85),
    "MEDIUM": (2, 1.15),
    "HIGH": (3, 1.55),
    "CRITICAL": (4, 1.90),
}


def _standardize_matrix(X: List[List[float]]) -> Tuple[List[List[float]], List[float], List[float]]:
    n_rows = len(X)
    n_cols = len(X[0])
    means = [sum(row[c] for row in X) / n_rows for c in range(n_cols)]
    stds = []
    for c in range(n_cols):
        var = sum((row[c] - means[c]) ** 2 for row in X) / n_rows
        stds.append(math.sqrt(var) if var > 1e-12 else 1.0)
    scaled = [[1.0] + [(row[c] - means[c]) / stds[c] for c in range(n_cols)] for row in X]
    return scaled, means, stds


def _solve_ridge(X: List[List[float]], y: List[float], alpha: float = 1.0) -> List[float]:
    """Pure-Python Ridge Regression solver via Gauss-Jordan elimination (zero scipy/sklearn footprint)."""
    n_features = len(X[0])
    a = [[0.0] * n_features for _ in range(n_features)]
    b = [0.0] * n_features
    for row, target in zip(X, y):
        for i in range(n_features):
            b[i] += row[i] * target
            for j in range(n_features):
                a[i][j] += row[i] * row[j]
    for i in range(1, n_features):
        a[i][i] += alpha

    aug = [a[i] + [b[i]] for i in range(n_features)]
    for col in range(n_features):
        pivot = max(range(col, n_features), key=lambda r: abs(aug[r][col]))
        aug[col], aug[pivot] = aug[pivot], aug[col]
        diag = aug[col][col] if abs(aug[col][col]) > 1e-12 else 1e-12
        for j in range(col, n_features + 1):
            aug[col][j] /= diag
        for r in range(n_features):
            if r != col:
                factor = aug[r][col]
                for j in range(col, n_features + 1):
                    aug[r][j] -= factor * aug[col][j]
    return [aug[i][n_features] for i in range(n_features)]


class PatternAIEstimator:
    """Industrial pattern cost & lead-time regression engine (sklearn locally, pure-Python Ridge on Vercel)."""

    def __init__(self) -> None:
        self.price_pipeline = None
        self.lead_pipeline = None
        self.price_weights: List[float] = []
        self.lead_weights: List[float] = []
        self.feature_means: List[float] = []
        self.feature_stds: List[float] = []
        if HAS_SKLEARN:
            self.model_version = "KPC-Sklearn-GBR-v2.4"
            self._train_sklearn_models()
        else:
            self.model_version = "KPC-PyRidge-v2.4"
            self._train_pure_python_models()

    def _generate_pure_corpus(self) -> Tuple[List[List[float]], List[float], List[float]]:
        rng = random.Random(42)
        mat_mults = [0.90, 1.35, 1.25, 1.85, 2.15, 2.45]
        pat_mults = [0.85, 1.15, 1.35, 1.45, 1.25, 1.55]
        comp_mults = [0.0, 0.85, 1.15, 1.55, 1.90]
        X_rows: List[List[float]] = []
        y_price: List[float] = []
        y_lead: List[float] = []
        for _ in range(600):
            mc = rng.randint(0, 5)
            pc = rng.randint(0, 5)
            vol = rng.uniform(5.0, 280.0)
            cl = rng.randint(1, 4)
            cb = rng.randint(0, 4)
            qty = rng.randint(1, 11)
            tol = rng.randint(0, 1)

            mm = mat_mults[mc]
            pm = pat_mults[pc]
            cm = comp_mults[cl]
            base_mat = vol * 185.0 * mm
            mach = (11500.0 + vol * 92.0) * pm * cm
            core = cb * 4800.0 * (1.0 + 0.15 * tol)
            unit = max(9500.0, base_mat + mach + core + tol * 6500.0 + rng.gauss(0, 900.0))
            lead = max(5.0, min(65.0, round(5.0 + vol / 42.0 + cl * 3.2 + cb * 1.6 + mc * 1.4 + tol * 2.5 + qty * 0.8)))

            X_rows.append([float(mc), float(pc), vol, float(cl), float(cb), float(tol), vol * mm, pm * cm, vol * pm * cm])
            y_price.append(unit)
            y_lead.append(lead)
        return X_rows, y_price, y_lead

    def _train_pure_python_models(self) -> None:
        X, y_price, y_lead = self._generate_pure_corpus()
        X_scaled, self.feature_means, self.feature_stds = _standardize_matrix(X)
        self.price_weights = _solve_ridge(X_scaled, y_price, alpha=2.5)
        self.lead_weights = _solve_ridge(X_scaled, y_lead, alpha=2.5)

    def _train_sklearn_models(self) -> None:
        rng = np.random.default_rng(42)
        n_samples = 600
        material_codes = rng.integers(0, 6, size=n_samples)
        pattern_codes = rng.integers(0, 6, size=n_samples)
        volume_dm3 = rng.uniform(5.0, 280.0, size=n_samples)
        complexity_lvl = rng.integers(1, 5, size=n_samples)
        core_boxes = rng.integers(0, 5, size=n_samples)
        qty = rng.integers(1, 12, size=n_samples)
        tight_tolerance = rng.integers(0, 2, size=n_samples)

        mat_mult = np.array([0.90, 1.35, 1.25, 1.85, 2.15, 2.45])[material_codes]
        pat_mult = np.array([0.85, 1.15, 1.35, 1.45, 1.25, 1.55])[pattern_codes]
        comp_mult = np.array([0.0, 0.85, 1.15, 1.55, 1.90])[complexity_lvl]

        base_material_cost = volume_dm3 * 185.0 * mat_mult
        machining_cost = (11500.0 + volume_dm3 * 92.0) * pat_mult * comp_mult
        core_cost = core_boxes * 4800.0 * (1.0 + 0.15 * tight_tolerance)
        tol_cost = tight_tolerance * 6500.0
        unit_price = base_material_cost + machining_cost + core_cost + tol_cost

        discount = np.where(qty >= 5, 0.88, np.where(qty >= 3, 0.93, 1.0))
        total_price = np.maximum(unit_price * qty * discount + rng.normal(0, 1200.0, size=n_samples), 9500.0)
        lead_days = np.clip(
            np.round(5.0 + (volume_dm3 / 42.0) + (complexity_lvl * 3.2) + (core_boxes * 1.6) + (material_codes * 1.4) + (tight_tolerance * 2.5) + (qty * 0.8) + rng.normal(0, 0.6, size=n_samples)),
            5,
            65,
        )

        X = np.column_stack([material_codes, pattern_codes, volume_dm3, complexity_lvl, core_boxes, qty, tight_tolerance])
        self.price_pipeline = Pipeline([
            ("scaler", StandardScaler()),
            ("regressor", GradientBoostingRegressor(n_estimators=160, learning_rate=0.07, max_depth=4, random_state=42)),
        ])
        self.price_pipeline.fit(X, total_price)

        self.lead_pipeline = Pipeline([
            ("scaler", StandardScaler()),
            ("regressor", RandomForestRegressor(n_estimators=120, max_depth=10, random_state=42)),
        ])
        self.lead_pipeline.fit(X, lead_days)

    def _resolve_material(self, material: str) -> Tuple[int, float, float]:
        for key, vals in MATERIAL_MAP.items():
            if key.lower() in material.lower() or material.lower() in key.lower():
                return vals
        if "wood" in material.lower() or "teak" in material.lower():
            return (1, 1.35, 1.0)
        if "alum" in material.lower():
            return (3, 1.85, 1.25)
        if "iron" in material.lower() or "steel" in material.lower():
            return (4, 2.15, 1.40)
        return (2, 1.40, 1.10)

    def _resolve_pattern_type(self, pattern_type: str) -> Tuple[int, float]:
        for key, vals in PATTERN_TYPE_MAP.items():
            if key.lower() in pattern_type.lower() or pattern_type.lower() in key.lower():
                return vals
        return (1, 1.20)

    def estimate(
        self,
        material: str,
        pattern_type: str,
        length_mm: float,
        width_mm: float,
        height_mm: float,
        complexity: str,
        core_boxes_count: int,
        quantity: int,
        tolerance_spec: str,
        has_cad_file: bool = False,
    ) -> Dict[str, Any]:
        mat_code, mat_mult, _ = self._resolve_material(material)
        pat_code, pat_mult = self._resolve_pattern_type(pattern_type)
        comp_code, comp_mult = COMPLEXITY_MAP.get(complexity.upper(), (2, 1.15))

        volume_dm3 = max((length_mm * width_mm * height_mm) / 1_000_000.0, 2.5)
        tight_tol = 1 if ("0.05" in tolerance_spec or "0.1" in tolerance_spec or "cmm" in tolerance_spec.lower()) else 0
        cb = max(0, core_boxes_count)
        qty = max(1, quantity)

        if HAS_SKLEARN and self.price_pipeline is not None:
            features = np.array([[mat_code, pat_code, volume_dm3, comp_code, cb, qty, tight_tol]])
            predicted_price = float(self.price_pipeline.predict(features)[0])
            predicted_lead = int(max(5, round(float(self.lead_pipeline.predict(features)[0]))))
        else:
            raw = [float(mat_code), float(pat_code), volume_dm3, float(comp_code), float(cb), float(tight_tol), volume_dm3 * mat_mult, pat_mult * comp_mult, volume_dm3 * pat_mult * comp_mult]
            row = [1.0] + [(v - m) / s for v, m, s in zip(raw, self.feature_means, self.feature_stds)]
            unit_pred = max(9500.0, sum(w * x for w, x in zip(self.price_weights, row)))
            disc = 0.88 if qty >= 5 else (0.93 if qty >= 3 else 1.0)
            predicted_price = unit_pred * qty * disc
            predicted_lead = int(max(5, min(65, round(sum(w * x for w, x in zip(self.lead_weights, row)) + qty * 0.8))))

        estimated_price = round(predicted_price / 100.0) * 100.0
        min_price = round((estimated_price * 0.91) / 100.0) * 100.0
        max_price = round((estimated_price * 1.11) / 100.0) * 100.0

        confidence = 0.87
        if has_cad_file:
            confidence += 0.06
        if 5.0 <= volume_dm3 <= 220.0:
            confidence += 0.03
        confidence = round(min(confidence, 0.97), 2)

        raw_material_share = round(estimated_price * 0.34, 2)
        cad_cam_share = round(estimated_price * 0.16, 2)
        machining_share = round(estimated_price * 0.32, 2)
        finishing_qc_share = round(estimated_price - (raw_material_share + cad_cam_share + machining_share), 2)

        return {
            "estimated_price_inr": estimated_price,
            "min_price_inr": min_price,
            "max_price_inr": max_price,
            "estimated_lead_days": predicted_lead,
            "confidence_score": confidence,
            "model_version": self.model_version,
            "breakdown_json": {
                "raw_material_cost_inr": raw_material_share,
                "cad_cam_engineering_inr": cad_cam_share,
                "cnc_wood_fabrication_inr": machining_share,
                "coating_cmm_inspection_inr": finishing_qc_share,
                "volume_dm3": round(volume_dm3, 2),
                "material_factor": mat_mult,
                "pattern_factor": pat_mult,
                "complexity_factor": comp_mult,
                "cad_file_verified": has_cad_file,
            },
            "feature_vector_json": {
                "material_code": mat_code,
                "pattern_code": pat_code,
                "volume_dm3": round(volume_dm3, 3),
                "complexity_level": comp_code,
                "core_boxes_count": cb,
                "quantity": qty,
                "tight_tolerance": tight_tol,
            },
        }


ai_estimator = PatternAIEstimator()


async def generate_ai_chat_response(prompt: str, context_summary: str) -> Tuple[str, str, int]:
    """Generate KPC industrial engineering & ERP response with OpenAI if configured, else deterministic fallback."""
    start_ts = time.perf_counter()

    if settings.OPENAI_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": "gpt-4o-mini",
                        "messages": [
                            {
                                "role": "system",
                                "content": (
                                    "You are KPC Engineering AI Assistant for Khodel Pattern Craft "
                                    "(L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415, GSTIN: 24AAEFK7650C1ZM). "
                                    "Advise on Wooden (Burma Teak, Pine) and Metallic (Aluminium 6061, Cast Iron) foundry patterns, "
                                    "shrinkage allowances, draft angles, CMM tolerances, RFQs, and live order context.\n"
                                    f"Live Context: {context_summary}"
                                ),
                            },
                            {"role": "user", "content": prompt},
                        ],
                        "temperature": 0.3,
                        "max_tokens": 320,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    text = data["choices"][0]["message"]["content"].strip()
                    latency = int((time.perf_counter() - start_ts) * 1000)
                    return text, "openai-gpt-4o-mini", latency
        except Exception:
            pass

    q = prompt.lower()
    if any(k in q for k in ["price", "cost", "quote", "estimate", "budget", "rate"]):
        reply = (
            "For custom pattern costing at Khodel Pattern Craft, pricing depends on pattern type (Single, Split, Match Plate, Core Box), "
            "material (Pine Wood ~0.9x, Burma Teak ~1.35x, Aluminium 6061 ~1.85x, Cast Iron ~2.15x), bounding volume, and CMM tolerance. "
            "Submit an RFQ with your CAD drawing (.step/.stl/.dwg/.pdf) and our AI estimator gives an instant cost & lead-time range."
        )
    elif any(k in q for k in ["teak", "wood", "pine", "aluminium", "iron", "material", "shrinkage", "draft"]):
        reply = (
            "Material Selection Guide (Odhav Foundry Standards):\n"
            "• Seasoned Burma Teak: Best for medium batch sand-casting (100–500 moulds), 1.0–1.5° draft angle, coated with epoxy pattern lacquer.\n"
            "• Aluminium 6061-T6 / Cast Iron: Recommended for high-volume automated moulding (>1,000 moulds) with +/- 0.10mm CNC tolerance.\n"
            "• Standard Shrinkage Allowances: Cast Iron 1.0%, Steel 2.0%, Aluminium 1.3%, Brass/Bronze 1.5%."
        )
    elif any(k in q for k in ["stage", "track", "order", "delivery", "lead", "status", "progress"]):
        reply = (
            f"Current Live ERP Context: {context_summary}\n"
            "Every order at KPC moves through 11 tracked stages from ORDER_CREATED -> CAD_CAM_PROGRAMMING -> "
            "PATTERN_FABRICATION_MACHINING -> QUALITY_INSPECTION_CMM -> SHIPPED_IN_TRANSIT -> ORDER_COMPLETED with real-time updates."
        )
    elif any(k in q for k in ["gst", "invoice", "address", "contact", "odhav", "khodel"]):
        reply = (
            "Khodel Pattern Craft (KPC) — Manufacturer of Wooden & Metallic Patterns.\n"
            "Address: L/564, G.I.D.C. Estate, Odhav, Ahmedabad - 382415, Gujarat.\n"
            "Contact: 079-22971570 | +91 9979231737 | GSTIN: 24AAEFK7650C1ZM.\n"
            "HSN Code for Foundry Patterns: 8480 (18% GST: 9% CGST + 9% SGST within Gujarat)."
        )
    else:
        reply = (
            f"KPC Engineering Assistant ready. {context_summary}\n"
            "Ask me about pattern material selection (Burma Teak vs Aluminium 6061 vs Cast Iron), "
            "shrinkage & draft allowances, RFQ CAD upload formats (.step/.stl/.dwg/.pdf), GST invoicing (HSN 8480), or live production tracking."
        )

    latency = max(8, int((time.perf_counter() - start_ts) * 1000))
    return reply, "kpc-deterministic-advisor", latency
