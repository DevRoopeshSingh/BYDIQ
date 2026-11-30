"""Pydantic v2 request models (mirrored in frontend/src/lib/types.ts)."""

from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

ListingType = Literal["auction"]  # BYDIQ inventory is bank-auction only
Category = Literal["residential", "commercial", "industrial", "land"]
Outcome = Literal["successful", "unsuccessful", "cancelled", "postponed", "rescheduled", "withdrawn", "pending"]


class RegisterIn(BaseModel):
    name: str = Field(min_length=2)
    email: EmailStr
    password: str = Field(min_length=8)
    phone: str | None = None
    city: str | None = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str
    new_password: str = Field(min_length=8)


class StaffInviteIn(BaseModel):
    name: str = Field(min_length=2)
    email: EmailStr
    password: str = Field(min_length=8)
    phone: str | None = None
    role: Literal["director", "admin", "editor", "inspector", "support"]


class ProfileIn(BaseModel):
    name: str
    phone: str | None = None
    city: str | None = None


class PrefsIn(BaseModel):
    channels: Literal["email", "whatsapp", "both", "none"] = "both"
    frequency: Literal["instant", "daily", "weekly"] = "instant"
    email_consent: bool = True
    whatsapp_consent: bool = False
    types: dict[str, bool] = {}


class RequirementIn(BaseModel):
    name: str
    purpose: Literal["personal_home", "investment", "commercial", "land", "other"] = "personal_home"
    city: str
    locality: str | None = None
    category: Category | None = None
    sub_type: str | None = None
    bhk: int | None = None
    min_budget: float | None = None
    max_budget: float | None = None
    min_area: float | None = None
    max_area: float | None = None
    area_basis: Literal["carpet", "builtup"] = "carpet"
    parking: int = 0
    condition: str | None = None
    ready_to_move: bool = False
    listing_pref: Literal["auction", "any"] = "auction"


class FavouriteIn(BaseModel):
    property_id: str


class ScenarioIn(BaseModel):
    tool_slug: str
    tool_name: str
    name: str
    inputs: dict[str, Any]
    outputs: dict[str, Any]


class ReportIn(BaseModel):
    title: str
    kind: Literal["market", "compare", "dossier", "calculator"]
    payload: dict[str, Any]


class EnquiryIn(BaseModel):
    type: Literal["loan", "inspection", "legal", "hni", "support", "contact", "partner"]
    name: str = Field(min_length=2)
    email: EmailStr
    phone: str = Field(min_length=6)
    property_id: str | None = None
    message: str | None = None
    details: dict[str, Any] = {}


class EnquiryUpdate(BaseModel):
    status: Literal["new", "in_review", "scheduled", "rescheduled", "confirmed", "completed", "referred", "closed", "rejected"]
    note: str | None = None
    scheduled_date: str | None = None


class CheckoutIn(BaseModel):
    plan: Literal["essential", "premium"]


class VerifyIn(BaseModel):
    order_id: str
    razorpay_payment_id: str | None = None
    razorpay_signature: str | None = None


class PropertyIn(BaseModel):
    title: str
    listing_type: ListingType
    category: Category
    sub_type: str
    config: str | None = None
    bhk: int | None = None
    city: str
    state: str = "Maharashtra"
    locality: str
    address: str | None = None
    lat: float
    lng: float
    carpet_area: float | None = None
    builtup_area: float | None = None
    super_builtup_area: float | None = None
    price: float
    parking: int = 0
    building_age: int | None = None
    floor: str | None = None
    condition: str = "Good"
    ready_to_move: bool = True
    amenities: list[str] = []
    possession: Literal["physical", "symbolic", "na"] = "na"
    bank: str | None = None
    notice_type: str | None = None
    auction_date: str | None = None
    emd: float | None = None
    auction_status: Literal["upcoming", "live", "postponed", "cancelled", "sold", "unsold", "na"] = "na"
    source: str = "BYDIQ Admin"
    source_url: str | None = None
    description: str | None = None
    images: list[str] = []
    monthly_rent_estimate: float | None = None
    society_dues: float | None = None
    tax_dues: float | None = None
    hni: bool = False
    verification: Literal["demo", "unverified", "verified"] = "unverified"


class AuctionEventIn(BaseModel):
    auction_date: str
    reserve_price: float
    emd: float | None = None
    bank: str | None = None
    notice_url: str | None = None
    outcome: Outcome = "pending"
    possession: Literal["physical", "symbolic", "na"] = "na"
    remarks: str | None = None
    sale_price: float | None = None
    revised_date: str | None = None
    emd_deadline: str | None = None
    verified: bool = True


class AuctionOutcomeIn(BaseModel):
    outcome: Outcome
    remarks: str | None = None
    sale_price: float | None = None
    revised_date: str | None = None


class SourceIn(BaseModel):
    name: str
    kind: Literal["portal", "api", "feed", "official", "registry", "partner"]
    status: Literal["awaiting_agreement", "active", "paused", "demo"] = "awaiting_agreement"
    requires: str | None = None
    attribution: str | None = None


class ImportIn(BaseModel):
    kind: Literal["comparables", "properties"]
    rows: list[dict[str, Any]]


class MergeIn(BaseModel):
    canonical_id: str
    duplicate_id: str


class LocalityIn(BaseModel):
    city: str
    state: str
    name: str
    lat: float
    lng: float


class ArticleIn(BaseModel):
    slug: str
    title: str
    category: str
    type: Literal["article", "guide", "faq", "tutorial", "checklist"] = "article"
    summary: str
    body: str
    read_min: int = 5
    checklist: list[str] = []
    seo_title: str | None = None
    seo_description: str | None = None


class ContentIn(BaseModel):
    title: str
    body: str
    seo_title: str | None = None
    seo_description: str | None = None


class PlanIn(BaseModel):
    name: str
    price: int
    features: list[str]


class RoleIn(BaseModel):
    role: Literal["customer", "director", "admin", "editor", "inspector", "support"]
