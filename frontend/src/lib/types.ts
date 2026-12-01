// Hand-written mirrors of backend Pydantic models / response shapes. Keep in sync with backend/models + routers.
export type Plan = "free" | "essential" | "premium";
export type Role = "customer" | "director" | "admin" | "editor" | "inspector" | "support";
export type ListingType = "auction";
export type Category = "residential" | "commercial" | "industrial" | "land";
export type Outcome = "successful" | "unsuccessful" | "cancelled" | "postponed" | "rescheduled" | "withdrawn" | "pending";
export type Tier = "exact" | "nearby" | "potential";

export interface Prefs {
  channels: "email" | "whatsapp" | "both" | "none";
  frequency: "instant" | "daily" | "weekly";
  email_consent: boolean;
  whatsapp_consent: boolean;
  consent_at: string | null;
  types: Record<string, boolean>;
}
export interface User { id: string; email: string; name: string; phone: string | null; role: Role; plan: Plan; created_at: string; city: string | null; prefs: Prefs; plan_expires_at: string | null; inspection_restricted: boolean | null }

export interface Property {
  id: string; piq_id: string; title: string; listing_type: ListingType; category: Category; sub_type: string; config: string | null;
  bhk: number | null; city: string; state: string; locality: string; address: string | null; lat: number | null; lng: number | null; access_level: number;
  carpet_area: number | null; builtup_area: number | null; super_builtup_area: number | null; price: number; price_psf: number | null;
  parking: number | null; building_age: number | null; floor: string | null; condition: string | null; ready_to_move: boolean | null; amenities: string[];
  possession: "physical" | "symbolic" | "na" | null; bank: string | null; bank_branch?: string | null; notice_type: string | null;
  auction_date: string | null; emd: number | null; auction_status: string; source: string | null; source_url: string | null;
  description: string | null; images: string[]; monthly_rent_estimate: number | null; society_dues: number | null; tax_dues: number | null;
  hni: boolean; verification: "demo" | "unverified" | "verified"; is_demo: boolean; status: string; merged_into: string | null;
  views: number; price_reduced: boolean; reduction_pct: number; first_reserve?: number; created_at: string;
  sources?: { source: string; url: string | null; recorded_at: string }[];
}
export interface AuctionEvent {
  id: string; property_id: string; auction_no: number; auction_date: string; reserve_price: number; emd: number | null; bank: string | null;
  notice_url: string | null; outcome: Outcome; possession: string; remarks: string | null; sale_price: number | null; revised_date: string | null;
  emd_deadline: string | null; verified: boolean; previous_reserve: number | null; reduction_amount: number | null; reduction_pct: number | null;
  total_reduction_from_first: number; total_reduction_pct_from_first: number; created_at: string; recorded_by: string;
}
export interface AuctionHistory { locked?: boolean; events: AuctionEvent[]; first_reserve: number | null; latest_reserve: number | null; total_reduction: number; total_reduction_pct: number }
export interface FileMeta { id: string; property_id: string; kind: string; filename: string; content_type: string; size: number; public: boolean; created_at: string }
export interface PropertyDetail { property: Property; auction_history: AuctionHistory; linked_listings: { id: string; piq_id: string; source: string; source_url: string | null }[]; files: FileMeta[]; is_favourite: boolean; similar: Property[]; access_level: number }

export interface Comparable {
  id: string; price_type: "asking" | "registered" | "auction_reserve" | "auction_sale"; city: string; locality: string; category: string; bhk: number | null;
  carpet_area: number | null; builtup_area: number | null; super_builtup_area: number | null; price: number; source: string; url: string | null;
  collected_at: string; distance_km: number | null; carpet_equiv: number; carpet_basis: string; psf_carpet: number | null; is_demo: boolean;
}
export interface Acquisition { price: number; stamp_duty: number; registration: number; known_dues: number; legal_and_diligence: number; total: number; assumptions: string }
export interface Investment { acquisition: Acquisition; market_benchmark: number | null; indicative_discount_pct: number | null; gross_rental_yield_pct: number | null; estimated_roi_5y_pct: number | null; roi_assumptions: string }
export interface MarketReport {
  subject_price: number; subject_price_type: string; subject_carpet_equiv: number | null; subject_area_basis: string; comparable_count: number; registered_count: number;
  lowest_asking: number | null; highest_asking: number | null; median_asking: number | null; median_asking_psf: number | null; median_registered_psf: number | null;
  asking_benchmark: number | null; registered_benchmark: number | null; indicative_difference_pct: number | null; confidence: "High" | "Medium" | "Low";
  sources: string[]; latest_collection: string | null; comparables: Comparable[]; auction_sales: Comparable[]; method: string; locked: boolean; investment: Investment;
}
export interface MarketResp { locked: boolean; access_level: number; acquisition: Acquisition | null; report: MarketReport | null }
export interface CompareRow { property: Property; acquisition: Acquisition; market: null | { asking_benchmark: number | null; median_asking_psf: number | null; comparable_count: number; confidence: string; indicative_difference_pct: number | null }; investment: Investment | null; auction_count: number | null; total_reduction_pct: number | null }

export interface RequirementInput {
  name: string; purpose: "personal_home" | "investment" | "commercial" | "land" | "other"; city: string; locality: string | null; category: Category | null;
  sub_type: string | null; bhk: number | null; min_budget: number | null; max_budget: number | null; min_area: number | null; max_area: number | null;
  area_basis: "carpet" | "builtup"; parking: number; condition: string | null; ready_to_move: boolean; listing_pref: "auction" | "any";
}
export interface Requirement extends RequirementInput { id: string; user_id: string; active: boolean; created_at: string; match_counts?: Record<Tier, number> }
export interface Match { tier: Tier; distance_km: number | null; reasons: string[]; property: Property; requirement_id: string; requirement_name: string }
export interface Favourite { property: Property; added_at: string; price_at_save: number | null }
export interface Notification { id: string; user_id: string; user_email: string; type: string; channel: "in_app" | "email" | "whatsapp"; status: string; error?: string | null; subject: string; body: string; property_id: string | null; created_at: string; read: boolean; attempts: number }
export interface Scenario { id: string; tool_slug: string; tool_name: string; name: string; inputs: Record<string, unknown>; outputs: Record<string, unknown>; created_at: string }
export interface SavedReport { id: string; title: string; kind: string; payload: Record<string, unknown>; created_at: string }
export interface Enquiry { id: string; ref: string; type: string; name: string; email: string; phone: string; property_id: string | null; property_title: string | null; property_piq_id?: string | null; message: string | null; details: Record<string, unknown>; status: string; scheduled_date?: string; history: { status: string; at: string; note?: string | null; by?: string }[]; created_at: string; user_id: string | null }
export interface PlanDef { code: Plan; name: string; price: number; features: string[] }
export interface Payment { id: string; user_id: string; user_email: string; plan: Plan; amount: number; gst_included: number; status: string; mode: string; order_id: string; payment_id: string; invoice_no: string; created_at: string; refund_reason?: string }
export interface Subscription { id: string; user_id: string; user_email: string; plan: Plan; status: string; auto_renew: boolean; current_period_start: string; current_period_end: string; created_at: string }
export interface Billing { plan: Plan; subscription: Subscription | null; payments: Payment[]; mode: "mock" | "razorpay" }
export interface CheckoutOut { order_id: string; amount: number; currency: string; mode: "mock" | "razorpay"; key_id: string | null; plan: PlanDef }
export interface Article { slug: string; title: string; category: string; type: string; summary: string; body?: string; read_min: number; checklist: string[]; related?: Article[] }
export interface Content { key: string; title: string; body: string; seo_title?: string; seo_description?: string }
export interface LocationCity { city: string; state: string; localities: { name: string; lat: number; lng: number }[] }
export interface FilterMeta { banks: string[]; sources: string[]; sub_types: string[]; conditions: string[] }
export interface Paged<T> { items: T[]; total: number; page: number; limit: number }
export interface Summary { favourites: number; requirements: number; unread: number; enquiries: number; scenarios: number; favourite_ids: string[] }
export interface Dossier { property: Property; market: MarketReport; investment: Investment; exit_scenarios: { strategy: string; years: number; assumed_growth_pct: number; exit_value: number; gain_vs_cost: number }[]; disclaimer: string }
export type Stats = Record<string, number>;
export interface Source { id: string; name: string; kind: string; status: string; requires: string | null; attribution: string | null; last_import: string | null; last_import_count?: number }
export interface DuplicatePair { a: Property; b: Property; distance_m: number; area_diff_pct: number; score: number; evidence: string[] }
export interface AuditLog { id: string; actor_email: string; actor_role: string; action: string; entity: string; entity_id: string; details: Record<string, unknown>; created_at: string }
export interface Integration { name: string; status: string; requires: string }
export interface EmailTemplate { type: string; subject: string; html: string }
export interface Consent { id: string; user_email: string; whatsapp: boolean; email: boolean; at: string }
export interface Customer extends User { favourites: number; requirements: number; last_login?: string }
export interface Inspection { id: string; ref: string; property_id: string; property_piq_id: string; property_title: string; user_name: string; user_email: string; user_phone: string | null; user_id: string; preferred_notes: string | null; status: string; kyc_status: string; allocated_at: string | null; coordinator: string | null; field_officer?: string | null; field_checked_in_at?: string | null; field_checked_out_at?: string | null; customer_request: { action: string; reason: string | null; at: string } | null; history: { status: string; at: string; by: string; note?: string | null }[]; created_at: string }
export interface InspectionExpense { id: string; inspection_id: string; inspection_ref: string; amount: number; category: string; note: string | null; submitted_by: string; status: string; created_at: string }
export interface Incident { id: string; user_id: string; inspection_ref: string; kind: string; number: number; outcome: string; fee_amount: number; fee_status: string | null; appeal: { text: string; at: string; status: string } | null; created_at: string }
export interface Kyc { user_id: string; user_email: string; user_name: string; doc_type: string; doc_number_masked: string; file_id: string; status: string; reason: string | null; submitted_at: string }
export interface MyInspections { inspections: Inspection[]; incidents: Incident[]; kyc: Kyc | null; kyc_documents: string[]; restricted: boolean; policy: string }
export interface Approval { id: string; kind: string; property_id: string; property_piq_id: string; property_title: string; changes: Record<string, [unknown, unknown]> | null; evidence_needed: string[]; sources: string | null; status: string; submitted_by: string; submitted_at: string; reason?: string }
export interface Verification { id: string; property_piq_id: string; condition_notes: string; possession_observed: string; dues_observed: string | null; dues_source: string | null; status: string; submitted_by: string; created_at: string; review_reason?: string }
