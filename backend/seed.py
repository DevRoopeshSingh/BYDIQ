"""Idempotent seed: DEMO DATA for BYDIQ. Run: cd /app/backend && python seed.py"""

import asyncio
import random
import uuid
from datetime import timedelta

from lib.auth import DEFAULT_PREFS, hash_pw
from lib.db import db, ensure_indexes
from lib.engine import now_utc
from lib.services import add_auction_event, psf

LOCALITIES = {
    ("Mumbai", "Maharashtra"): [("Worli", 19.0176, 72.8162), ("Nariman Point", 18.9256, 72.8242), ("Bandra Kurla Complex", 19.0662, 72.8654),
                                ("Andheri East", 19.1136, 72.8697), ("Powai", 19.1176, 72.9060), ("Dadar West", 19.0213, 72.8424),
                                ("Lower Parel", 18.9953, 72.8300), ("Bandra West", 19.0596, 72.8295), ("Goregaon East", 19.1663, 72.8526),
                                ("Chembur", 19.0522, 72.9005), ("Malad West", 19.1874, 72.8484), ("Prabhadevi", 19.0166, 72.8295)],
    ("Navi Mumbai", "Maharashtra"): [("Vashi", 19.0771, 72.9986), ("Kharghar", 19.0473, 73.0699), ("Ulwe", 18.9700, 73.0280),
                                     ("New Panvel", 18.9894, 73.1175), ("Dronagiri", 18.8700, 72.9500), ("Nerul", 19.0330, 73.0297),
                                     ("CBD Belapur", 19.0235, 73.0400), ("Airoli", 19.1590, 72.9986), ("Sanpada", 19.0607, 73.0103)],
    ("Thane", "Maharashtra"): [("Ghodbunder Road", 19.2600, 72.9700), ("Majiwada", 19.2196, 72.9774), ("Kolshet Road", 19.2290, 72.9900),
                               ("Wagle Estate", 19.2000, 72.9600), ("Hiranandani Estate", 19.2565, 72.9744), ("Kasarvadavali", 19.2720, 72.9700),
                               ("Naupada", 19.1943, 72.9718)],
}

IMG = ["https://images.unsplash.com/photo-1680416124510-5eae1beca412?w=1200&q=70",
       "https://images.unsplash.com/photo-1757924461488-ef9ad0670978?w=1200&q=70",
       "https://images.unsplash.com/photo-1738168246881-40f35f8aba0a?w=1200&q=70",
       "https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?w=1200&q=70",
       "https://images.unsplash.com/photo-1497366216548-37526070297c?w=1200&q=70",
       "https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=1200&q=70"]

# piq_id, title, listing, category, sub_type, config, bhk, city, locality, carpet, price, market, possession, bank, notice, days_to_auction, parking, age, condition, hni, rent, reserves(history)
PROPS = [
    ("BOM-WOR-042", "Sea-Facing Residence · Worli Sea Face", "auction", "residential", "Apartment", "3 BHK Luxury Apartment", 3, "Mumbai", "Worli", 1620, 4.85e7, 7.45e7, "physical", "State Bank of India (SAMB Nariman Point)", "SARFAESI Statutory Notice", 18, 2, 12, "Good", True, 260000, [5.6e7, 5.2e7, 4.85e7]),
    ("BOM-NP-019", "Prime Commercial Floor · Nariman Point", "auction", "commercial", "Office", "Fitted Office Suite", None, "Mumbai", "Nariman Point", 1150, 3.2e7, 4.37e7, "symbolic", "Bank of Baroda (CFS Branch)", "DRT Public Auction", 25, 1, 28, "Needs renovation", True, 210000, [3.6e7, 3.2e7]),
    ("NAV-PBR-108", "Waterfront Tower · Palm Beach Road", "auction", "residential", "Penthouse", "4 BHK Penthouse with Terrace", 4, "Navi Mumbai", "Vashi", 2380, 2.45e7, 4.0e7, "physical", "HDFC Bank (Special Assets Group)", "SARFAESI Auction", 34, 2, 9, "Good", True, 120000, [2.45e7]),
    ("BOM-BKC-071", "Signature Corporate Suite · BKC", "auction", "commercial", "Office", "Grade-A Commercial Space", None, "Mumbai", "Bandra Kurla Complex", 2100, 6.9e7, 1.071e8, "physical", "Punjab National Bank (Zonal Asset Recovery)", "SARFAESI Statutory Notice", 40, 3, 8, "Ready to move", True, 520000, [7.8e7, 6.9e7]),
    ("NAV-ULW-033", "Gokul Horizon · Ulwe", "auction", "residential", "Apartment", "2 BHK Coastal Apartment", 2, "Navi Mumbai", "Ulwe", 1020, 5.8e6, 8.2e6, "physical", "Union Bank of India", "SARFAESI Auction", 42, 1, 5, "Ready to move", False, 18000, [6.9e6, 6.4e6, 5.8e6]),
    ("NAV-NPV-014", "Shanti Sagar Heights · New Panvel", "auction", "residential", "Apartment", "1 BHK Compact Residence", 1, "Navi Mumbai", "New Panvel", 580, 2.85e6, 4.2e6, "physical", "Canara Bank", "SARFAESI Auction", 45, 0, 11, "Good", False, 11000, [2.85e6]),
    ("NAV-KHR-052", "Greenwood Valley Villa · Kharghar", "auction", "residential", "Independent House", "Independent House (G+1 Villa)", 4, "Navi Mumbai", "Kharghar", 1850, 1.48e7, 1.95e7, "physical", "ICICI Bank", "SARFAESI Auction", 46, 2, 14, "Good", False, 55000, [1.62e7, 1.48e7]),
    ("NAV-DRN-007", "CIDCO Approved Plot · Dronagiri", "auction", "land", "Plot", "CIDCO Transfer NA Plot", None, "Navi Mumbai", "Dronagiri", 2400, 6.5e6, 9.8e6, "physical", "Bank of India", "SARFAESI Auction", 48, 0, None, "Vacant land", False, None, [6.5e6]),
    ("BOM-AND-064", "Corporate Business Arcade · MIDC Andheri", "auction", "commercial", "Office", "Grade-A Commercial Office", None, "Mumbai", "Andheri East", 1150, 2.45e7, 3.4e7, "physical", "Axis Bank", "SARFAESI Auction", 49, 1, 16, "Good", False, 160000, [2.45e7]),
    ("BOM-POW-088", "Lakeview Residence · Powai", "auction", "residential", "Apartment", "3 BHK Modern Apartment", 3, "Mumbai", "Powai", 1410, 2.95e7, 3.9e7, "physical", "State Bank of India", "SARFAESI Auction", 50, 1, 10, "Ready to move", False, 115000, [3.3e7, 2.95e7]),
    ("BOM-DAD-026", "Shivaji Park Classic Residence · Dadar West", "auction", "residential", "Apartment", "2.5 BHK Heritage Residence", 2, "Mumbai", "Dadar West", 1280, 3.85e7, 4.95e7, "symbolic", "Bank of Maharashtra", "DRT Public Auction", 52, 1, 35, "Needs renovation", False, 120000, [3.85e7]),
    ("BOM-LPL-031", "Mill Compound Studio · Lower Parel", "auction", "commercial", "Office", "High-Ceiling Commercial Studio", None, "Mumbai", "Lower Parel", 1350, 4.1e7, 5.6e7, "symbolic", "Indian Bank", "SARFAESI Auction", 54, 1, 18, "Good", True, 280000, [4.1e7]),
    ("THN-GBR-011", "Lodha Amara Vicinity · Ghodbunder Road", "auction", "residential", "Apartment", "2 BHK Apartment", 2, "Thane", "Ghodbunder Road", 690, 8.9e6, 1.24e7, "physical", "Kotak Mahindra Bank", "SARFAESI Auction", 21, 1, 6, "Ready to move", False, 30000, [1.05e7, 9.6e6, 8.9e6]),
    ("THN-WGL-004", "Industrial Gala · Wagle Estate", "auction", "industrial", "Industrial Unit", "Industrial Gala with Loading Bay", None, "Thane", "Wagle Estate", 3200, 2.1e7, 2.9e7, "physical", "Bank of Baroda", "SARFAESI Auction", 30, 2, 22, "Good", False, 95000, [2.1e7]),
]

SOURCES = [("BYDIQ Admin", "partner", "active", None), ("Bank auction notices (official)", "official", "demo", "Official SARFAESI notices published by lending banks"),
           ("IBAPI / eAuction portals", "official", "awaiting_agreement", "Approved access to official auction portals"),
           ("99acres", "portal", "awaiting_agreement", "Commercial data-licensing agreement / approved API"),
           ("Magicbricks", "portal", "awaiting_agreement", "Commercial data-licensing agreement / approved API"),
           ("Housing.com", "portal", "awaiting_agreement", "Commercial data-licensing agreement / approved API"),
           ("NoBroker", "portal", "awaiting_agreement", "Commercial data-licensing agreement / approved API"),
           ("IGR Maharashtra (registered transactions)", "registry", "awaiting_agreement", "Permitted access to registered transaction data"),
           ("Demo comparables feed", "feed", "demo", "Synthetic data for development — clearly labelled DEMO")]

PLANS = [
    {"code": "free", "name": "Free", "price": 0, "features": ["Basic property discovery", "Basic property information", "Property education (Learn)", "Basic platform access", "Up to 5 Favourites and 1 saved requirement"]},
    {"code": "essential", "name": "Essential", "price": 850, "features": ["Full property information & market intelligence", "Unlimited inspection coordination*", "Unlimited saved properties and requirements", "Matching notifications (WhatsApp & email)", "Property comparisons", "Acquisition-cost calculator", "Risk checklist", "Maximum bid planner", "Loan enquiries"]},
    {"code": "premium", "name": "Premium", "price": 1250, "features": ["Everything in Essential", "Advanced risk analysis", "Advanced property intelligence reports", "DRT and case-status tracking where information is accessible", "Rental and investment analysis", "Exit planner", "Premium research dossiers", "Priority customer support"]},
]


def A(slug, title, cat, typ, summary, body, checklist=None):
    return {"slug": slug, "title": title, "category": cat, "type": typ, "summary": summary, "body": body, "checklist": checklist or [],
            "read_min": max(3, len(body.split()) // 180 + 2)}


ARTICLES = [
    A("bank-auction-basics", "Bank Auction Basics: How Distressed Property Sales Work in India", "Auction Fundamentals", "guide",
      "Why banks auction properties, who can bid, and what an auction purchase really involves.",
      "## Why banks auction property\nWhen a borrower defaults on a secured loan, the lender may enforce its security interest and sell the mortgaged property to recover dues. Most residential and commercial auctions in India are conducted under the SARFAESI Act, 2002, or through Debt Recovery Tribunal (DRT) recovery officers.\n\n## Who can bid\nAny individual, company or partnership firm that completes KYC, deposits the Earnest Money Deposit (EMD) and accepts the bank's terms may participate. Most auctions are now conducted online through e-auction service providers appointed by the bank.\n\n## What you are buying\nBank auctions are typically sold on an 'as is where is, as is what is and whatever there is' basis. The bank does not usually warrant title, physical condition, occupancy or outstanding dues. This is why independent due diligence is essential before you bid.\n\n## Key steps\n1. Identify the property and read the sale notice carefully.\n2. Inspect the property where the bank allows it.\n3. Complete title and dues verification.\n4. Deposit EMD and submit the bid form before the deadline.\n5. Participate in the e-auction and, if successful, pay the balance within the stipulated timeline.\n6. Receive the sale certificate and complete registration."),
    A("sarfaesi-act-explained", "The SARFAESI Act Explained for Property Buyers", "Legal Framework", "article",
      "Sections 13(2), 13(4) and 14 — and what they mean for the property you are considering.",
      "## Purpose of the Act\nThe Securitisation and Reconstruction of Financial Assets and Enforcement of Security Interest Act, 2002 allows banks and financial institutions to enforce security without court intervention, subject to statutory safeguards.\n\n## Section 13(2) demand notice\nThe lender issues a 60-day demand notice to the borrower. If the dues remain unpaid, the lender can take further measures.\n\n## Section 13(4) possession\nThe lender may take possession of the secured asset. Possession can be symbolic (a notice is affixed and published) or physical.\n\n## Section 14 assistance\nWhere the borrower or occupant resists, the lender applies to the Chief Metropolitan Magistrate or District Magistrate for assistance in taking physical possession. This can take several months.\n\n## Sale under Rules 8 and 9\nThe Security Interest (Enforcement) Rules prescribe valuation, a reserve price, public notice periods (generally 30 days for a sale notice) and the payment schedule for the successful bidder.\n\n## Borrower rights\nThe borrower may redeem the property by paying all dues before the sale notice is published, and may challenge the measures before the DRT under Section 17."),
    A("understanding-emd", "Earnest Money Deposit (EMD): Rules, Refunds and Forfeiture", "Auction Fundamentals", "article",
      "How EMD is calculated, when it is refunded, and the situations in which it can be forfeited.",
      "## What is EMD\nThe Earnest Money Deposit is typically 10% of the reserve price, paid before the bid submission deadline through NEFT/RTGS or a demand draft as specified in the sale notice.\n\n## Refunds\nUnsuccessful bidders are generally refunded their EMD without interest after the auction, according to the bank's process and timeline. Refund timing is governed by the bank, not by BYDIQ.\n\n## Adjustment\nFor the successful bidder, EMD is adjusted against the 25% of the bid amount usually payable immediately or by the next working day.\n\n## Forfeiture\nIf the successful bidder fails to pay the balance within the stipulated period (commonly 15 days, extendable in writing up to 90 days at the bank's discretion), the deposit can be forfeited and the property re-auctioned.\n\n## Practical tip\nPlan your financing before you deposit EMD. Use the BYDIQ EMD Calculator and Auction Timeline Planner to map payment obligations."),
    A("reserve-price", "Reserve Price: How It Is Set and Why It Falls", "Auction Fundamentals", "article",
      "Reserve price is the minimum acceptable bid — understand valuation, re-auctions and genuine reductions.",
      "## Definition\nThe reserve price is the minimum price below which the bank will not sell. Under the SARFAESI rules it is fixed in consultation with the borrower, based on a valuation by an approved valuer.\n\n## Why reserve prices are revised\nWhen an auction fails to attract a valid bid, the bank may re-issue the notice with a revised reserve price, often 5–15% lower. Several consecutive reductions can occur.\n\n## Reading reductions correctly\nPrice Reduction % = ((Previous Reserve − New Reserve) ÷ Previous Reserve) × 100. BYDIQ records every notice as a separate historical event and only shows a reduction badge when a genuinely lower reserve price has been recorded.\n\n## Reserve vs market value\nA lower reserve is not automatically a bargain. Factor in occupancy, dues, title issues, renovation and holding costs before comparing against market benchmarks."),
    A("auction-notice-interpretation", "How to Read a Bank Auction Sale Notice", "Auction Fundamentals", "tutorial",
      "A line-by-line walkthrough of the information contained in a typical e-auction sale notice.",
      "## Key fields\n- Borrower and guarantor names\n- Description of the secured asset, including survey/CTS number and carpet area\n- Reserve price, EMD and bid increment\n- Date and time of the e-auction\n- Last date for EMD and bid submission\n- Inspection date and contact officer\n- Known encumbrances and dues\n- Type of possession\n\n## Fine print\nLook for phrases such as 'as is where is', 'the bank is not aware of any encumbrance' and 'statutory dues, if any, are payable by the purchaser'. These shift risk to the buyer.\n\n## Red flags\nMissing area details, absence of possession status, references to pending litigation, or a property described as 'tenanted' all warrant deeper investigation."),
    A("bidding-process", "The E-Auction Bidding Process, Step by Step", "Auction Fundamentals", "tutorial",
      "Registration, digital signatures, bid increments, extensions and post-auction formalities.",
      "## Before the auction\nRegister on the e-auction platform named in the notice, upload KYC, obtain a class III digital signature certificate if required, and pay EMD.\n\n## During the auction\nThe opening bid is usually at least the reserve price. Each subsequent bid must exceed the current highest bid by the stated increment. Many platforms auto-extend the auction by a few minutes when a bid is placed near closing time.\n\n## After the auction\nThe successful bidder receives a confirmation, pays 25% of the bid amount (less EMD) promptly and the remaining 75% within the stipulated time. The authorised officer then issues a sale certificate."),
    A("physical-vs-symbolic-possession", "Physical vs Symbolic Possession: Why It Matters", "Legal Framework", "article",
      "The single most important risk factor in a bank auction purchase.",
      "## Symbolic possession\nThe bank has published a possession notice but the property may still be occupied by the borrower or a tenant. The buyer may need the bank to pursue Section 14 proceedings, which can take months.\n\n## Physical possession\nThe bank holds the keys and can hand over vacant possession. This substantially reduces post-purchase risk.\n\n## How to evaluate\nAsk the authorised officer for the possession status in writing, inspect the property, and check whether any Section 14 application or tenancy claim is pending. Factor potential delay costs into your maximum bid."),
    A("cersai-search", "CERSAI Searches: Checking Registered Security Interests", "Due Diligence", "guide",
      "How the Central Registry helps you identify other charges on the property.",
      "## What is CERSAI\nThe Central Registry of Securitisation Asset Reconstruction and Security Interest of India maintains records of security interests created over property.\n\n## Why search\nA search can reveal whether other lenders have registered charges on the same asset, which may indicate competing claims.\n\n## How\nSearches can be conducted on the CERSAI portal using property or borrower details for a nominal fee. Combine the result with a sub-registrar encumbrance search for a complete view."),
    A("title-due-diligence", "Title and Document Due Diligence for Auction Properties", "Due Diligence", "checklist",
      "The documents to request and verify before submitting EMD.",
      "## Why it matters\nBanks generally do not warrant title. A thorough review by an independent advocate is the buyer's primary protection.\n\n## Core documents\nChain of title deeds (ideally 30 years), the original mortgage documents held by the bank, society share certificate, occupation certificate, approved plans, property tax receipts and the latest society no-dues position.\n\n## Searches\nSub-registrar encumbrance search, CERSAI search, litigation search in civil courts and DRT, and municipal record verification.\n\nBYDIQ can coordinate referrals to independent legal professionals; we do not ourselves certify title.",
      ["Obtain the sale notice and terms of sale", "Request copies of title deeds held by the bank", "30-year title search at sub-registrar", "CERSAI search for other charges", "Litigation search (civil courts & DRT)", "Verify OC/CC and approved plans", "Check property tax and utility arrears", "Obtain society no-dues or dues statement", "Confirm possession status in writing", "Independent advocate's title opinion"]),
    A("drt-recovery-proceedings", "DRT and Recovery Proceedings: What Buyers Should Know", "Legal Framework", "article",
      "How Debt Recovery Tribunal cases and appeals can affect an auctioned property.",
      "## DRT auctions\nUnder the Recovery of Debts and Bankruptcy Act, recovery officers of the DRT can attach and auction property. These sales follow the tribunal's procedures and confirmation.\n\n## Section 17 applications\nBorrowers can challenge SARFAESI measures before the DRT. A pending application does not always stop a sale, but it can delay confirmation or possession.\n\n## Checking status\nCase status for many tribunals is available on the DRT portal. Premium members can track case status where information is publicly accessible."),
    A("property-registration", "Registering an Auction Purchase", "Costs & Registration", "guide",
      "From sale certificate to sub-registrar — completing the transfer.",
      "## Sale certificate\nOn full payment, the authorised officer issues a sale certificate. In Maharashtra this is presented for registration at the sub-registrar office with applicable stamp duty.\n\n## Society transfer\nApply to the cooperative housing society for transfer of the share certificate. Societies may levy transfer charges within limits set by bye-laws.\n\n## Mutation\nUpdate municipal property tax records and utility connections in your name."),
    A("stamp-duty-guide", "Stamp Duty and Registration Charges in Maharashtra", "Costs & Registration", "article",
      "Current rates, metro cess and concessions — with a clear note on assumptions.",
      "## Rates used by BYDIQ\nFor Mumbai, Thane, Navi Mumbai and other urban areas with metro cess, BYDIQ calculators assume 6% (5% stamp duty + 1% metro cess) with registration at 1% capped at ₹30,000. Women purchasers may be eligible for a 1% concession subject to conditions. Rates were last reviewed with effect from 1 April 2024.\n\n## Valuation basis\nStamp duty is payable on the higher of the transaction value and the ready reckoner value.\n\n## Disclaimer\nRates change. Always confirm the applicable rate with the sub-registrar or your advocate before payment."),
    A("society-dues", "Society Dues and Outstanding Liabilities", "Costs & Registration", "article",
      "Why unpaid maintenance, sinking fund and property tax can materially change your acquisition cost.",
      "## Who pays\nMost sale notices state that statutory and society dues are the purchaser's responsibility. Unpaid dues of several years can run into lakhs of rupees.\n\n## How to verify\nRequest a written dues statement from the society and municipal corporation. Include interest and penalties.\n\n## Use the calculator\nAdd these amounts to the BYDIQ Acquisition Cost Calculator before deciding your maximum bid."),
    A("auction-financing", "Financing an Auction Purchase", "Finance", "guide",
      "How auction home loans work, timelines and what lenders look for.",
      "## Timeline challenge\nThe balance 75% is commonly due within 15 days, so sanction must be arranged before bidding.\n\n## Lender appetite\nMany banks finance auction purchases, sometimes including properties auctioned by other banks, subject to title, valuation and possession status.\n\n## BYDIQ assistance\nWe refer enquiries to lending partners. Loan approval is solely at the lender's discretion."),
    A("property-valuation", "Property Valuation: Market Value, Ready Reckoner and Reserve Price", "Valuation & Returns", "article",
      "How valuers approach a property and why different prices are not comparable.",
      "## Four distinct prices\n1. Asking price on listing portals\n2. Registered transaction price\n3. Bank auction reserve price\n4. Actual auction sale price\n\nBYDIQ never represents an asking price as a completed transaction price.\n\n## Area basis\nAlways compare price per square foot on the same basis. Carpet area is the usable area within walls; built-up and super built-up areas include walls and common-area loading. BYDIQ converts built-up and super built-up areas to a carpet-equivalent before comparison."),
    A("rental-yield-roi", "Rental Yield and ROI for Property Investors", "Valuation & Returns", "article",
      "Gross yield, net yield, cash-on-cash and annualised returns explained.",
      "## Gross rental yield\nAnnual rent ÷ total investment × 100.\n\n## Net rental yield\n(Annual rent − maintenance, tax, vacancy and insurance) ÷ total investment × 100.\n\n## ROI and annualised return\nROI = net profit ÷ total investment. Annualised return = (ending value ÷ starting value)^(1/years) − 1.\n\n## Discount is not ROI\nAn acquisition discount to market benchmark is an indicative entry advantage — not a realised return."),
    A("auction-risks", "Risks of Buying Bank Auction Property", "Due Diligence", "checklist",
      "A frank list of the risks that matter, and how to mitigate them.",
      "## Principal risks\n- Occupation and possession delays\n- Undisclosed dues and encumbrances\n- Title defects or pending litigation\n- Physical condition and hidden repairs\n- Financing timelines and EMD forfeiture\n- Borrower redemption or legal challenge\n\n## Mitigation\nInspect, verify, budget conservatively and set a maximum bid you will not exceed. Use the Auction Risk Assessment Tool for a structured score.",
      ["Confirm possession type", "Inspect the property", "Verify all dues in writing", "Independent title opinion", "Loan sanction in place before EMD", "Set and respect a maximum bid", "Budget for 6–12 months of holding costs"]),
    A("faq-emd-refund", "Is my EMD always refunded if I lose the auction?", "FAQs", "faq",
      "Refunds are processed by the bank according to its own terms.",
      "Unsuccessful bidders are generally refunded by the bank according to the terms of sale. BYDIQ does not hold or guarantee EMD amounts; please refer to the sale notice for the bank's refund process."),
    A("faq-inspection", "Can BYDIQ guarantee a property inspection?", "FAQs", "faq",
      "Inspection access depends on the bank and the property's status.",
      "We coordinate with authorised bank representatives and approved inspection partners, but inspection access is subject to the bank's rules, possession status and availability. Third-party travel, engineering or professional expenses are disclosed separately."),
    A("faq-data", "Where does BYDIQ's data come from?", "FAQs", "faq",
      "Official notices, authorised feeds and clearly-labelled demo data.",
      "Auction data is sourced from official bank notices and authorised partners. Comparable market data is used only from approved APIs, licensed feeds or permitted sources. During development, sample records are labelled DEMO DATA and must not be relied upon."),
]

CONTENT = {
    "home": ("Discover bank auction and market properties — with the numbers that matter.",
             "Tell us what you want to buy. BYDIQ finds exact and nearby matches across Mumbai, Navi Mumbai and Thane, benchmarks each opportunity against comparable market data, tracks reserve-price history, and models your full acquisition cost."),
    "terms": ("Terms of Use", "BYDIQ provides property discovery, research and coordination services. Information is indicative and must be verified against official sale notices. BYDIQ is not the seller of any auctioned property and does not guarantee title clearance, loan approval, inspection access, EMD refunds or discounts to market value.\n\nUse of the platform is subject to these terms, our privacy policy and applicable Indian law."),
    "privacy": ("Privacy Policy", "We collect the information you provide (name, email, mobile number, requirements and preferences) to deliver matching, notifications and services you request. WhatsApp messages are sent only with your explicit consent, which you can withdraw at any time in Notification Preferences. We do not sell personal data."),
    "refund": ("Refund Policy", "Membership fees are billed monthly. You may cancel at any time; access continues until the end of the current billing period. Refunds for duplicate or erroneous charges are processed within 7–10 working days to the original payment method."),
    "community-guidelines": ("Community Guidelines", "Use BYDIQ respectfully and lawfully. Do not submit false enquiries, misuse contact details of bank officers, or attempt to scrape or redistribute licensed data."),
    "contact": ("Grievance & Support", "Grievance Officer, BYDIQ. Email: support@bydiq.com. We acknowledge grievances within 48 hours and aim to resolve them within 15 days."),
}


async def main():
    for col in ("localities", "properties", "auction_events", "comparables", "articles", "content", "plans", "sources", "counters"):
        await db[col].drop()
    await ensure_indexes()
    now = now_utc()
    for (city, state), locs in LOCALITIES.items():
        await db.localities.insert_many([{"city": city, "state": state, "name": n, "lat": la, "lng": ln} for n, la, ln in locs])
    coords = {(c, n): (la, ln) for (c, _), locs in LOCALITIES.items() for n, la, ln in locs}
    await db.sources.insert_many([{"id": str(uuid.uuid4()), "name": n, "kind": k, "status": s, "requires": r, "attribution": n,
                                   "last_import": None, "created_at": now} for n, k, s, r in SOURCES])
    await db.plans.insert_many([dict(p) for p in PLANS])
    rnd = random.Random(42)
    for i, t in enumerate(PROPS):
        (pid, title, lt, cat, st, cfg, bhk, city, loc, carpet, price, market, poss, bank, notice, days, park, age, cond, hni, rent, reserves) = t
        la, ln = coords[(city, loc)]
        la += rnd.uniform(-0.004, 0.004)
        ln += rnd.uniform(-0.004, 0.004)
        auction = lt == "auction"
        doc = {"id": str(uuid.uuid4()), "piq_id": pid, "title": title, "listing_type": lt, "category": cat, "sub_type": st, "config": cfg,
               "bhk": bhk, "city": city, "state": "Maharashtra", "locality": loc, "address": f"{loc}, {city}", "lat": la, "lng": ln,
               "carpet_area": carpet, "builtup_area": round(carpet * 1.2) if cat != "land" else None, "super_builtup_area": None,
               "price": reserves[0] if auction else price, "parking": park, "building_age": age, "floor": None if cat == "land" else f"{rnd.randint(1, 18)} of {rnd.randint(19, 30)}",
               "condition": cond, "ready_to_move": cond in ("Ready to move", "Good"), "amenities": ["Lift", "Security", "Power backup"] if cat != "land" else [],
               "possession": poss, "bank": bank.split(" (")[0] if bank else None, "bank_branch": bank, "notice_type": notice,
               "auction_date": (now + timedelta(days=days)).date().isoformat() if auction else None, "emd": round(price * 0.1) if auction else None,
               "auction_status": "upcoming" if auction else "na", "source": "Bank auction notices (official)" if auction else "BYDIQ Admin",
               "source_url": None, "description": f"{cfg} in {loc}, {city}. {'Bank auction under ' + notice + '.' if auction else 'Conventional listing.'} DEMO DATA for development — not a verified listing.",
               "images": [IMG[i % 3] if cat == "residential" else IMG[4] if cat in ("commercial", "industrial") else IMG[5]],
               "monthly_rent_estimate": rent, "society_dues": rnd.choice([0, 45000, 120000]) if auction else 0, "tax_dues": rnd.choice([0, 18000]) if auction else 0,
               "hni": hni, "verification": "demo", "is_demo": True, "status": "active", "merged_into": None, "views": rnd.randint(40, 900),
               "price_reduced": False, "reduction_pct": 0, "created_at": now - timedelta(days=rnd.randint(0, 40)), "updated_at": now,
               "sources": [{"source": "Bank auction notices (official)" if auction else "BYDIQ Admin", "url": None, "recorded_at": now.isoformat()}]}
        doc["price_psf"] = psf(doc)
        await db.properties.insert_one(dict(doc))
        if auction:
            n = len(reserves)
            for k, r in enumerate(reserves):
                last = k == n - 1
                d = (now + timedelta(days=days - (n - 1 - k) * 75)).date().isoformat()
                await add_auction_event(doc, {"auction_date": d, "reserve_price": r, "emd": round(r * 0.1), "bank": bank, "notice_url": None,
                                              "outcome": "pending" if last else rnd.choice(["unsuccessful", "unsuccessful", "postponed"]),
                                              "possession": poss, "remarks": "DEMO DATA" if last else "No valid bids received (DEMO DATA)",
                                              "sale_price": None, "revised_date": None, "emd_deadline": None, "verified": True})
        # comparables (DEMO): asking + registered around market psf
        bench_psf = (market or price * (1 if lt == "sale" else 260)) / carpet if lt != "rent" else None
        if bench_psf:
            for j in range(7):
                ca = round(carpet * rnd.uniform(0.85, 1.15))
                basis = rnd.choice(["carpet", "carpet", "carpet", "builtup", "super_builtup"])
                comp = {"id": str(uuid.uuid4()), "price_type": "asking" if j < 5 else "registered", "city": city, "locality": loc,
                        "lat": la + rnd.uniform(-0.012, 0.012), "lng": ln + rnd.uniform(-0.012, 0.012), "category": cat, "bhk": bhk,
                        "carpet_area": ca if basis == "carpet" else None, "builtup_area": round(ca * 1.2) if basis == "builtup" else None,
                        "super_builtup_area": round(ca * 1.35) if basis == "super_builtup" else None,
                        "price": round(ca * bench_psf * rnd.uniform(0.9, 1.1) * (0.93 if j >= 5 else 1), -4), "floor": f"{rnd.randint(1, 20)}",
                        "building_age": rnd.randint(2, 25), "parking": rnd.randint(0, 2),
                        "source": ["99acres (DEMO)", "Magicbricks (DEMO)", "Housing.com (DEMO)", "NoBroker (DEMO)", "99acres (DEMO)", "IGR Maharashtra (DEMO)", "IGR Maharashtra (DEMO)"][j],
                        "url": None, "collected_at": (now - timedelta(days=rnd.randint(1, 30))).date().isoformat(), "is_demo": True}
                await db.comparables.insert_one(comp)
    await db.articles.insert_many([{**a, "order": i, "updated_at": now} for i, a in enumerate(ARTICLES)])
    await db.content.insert_many([{"key": k, "title": t, "body": b, "seo_title": f"{t} | BYDIQ", "seo_description": b[:150]} for k, (t, b) in CONTENT.items()])

    # users (idempotent upsert)
    await db.users.delete_many({"email": {"$regex": "@auctioniq\\.demo$"}})
    users = [("garvit@bydiq.com", "Director@123", "Garvit", "director", "premium"),
             ("hardik@bydiq.com", "Director@123", "Hardik", "director", "premium"),
             ("admin@bydiq.com", "Admin@123", "Aarav Admin", "admin", "premium"),
             ("editor@bydiq.com", "Editor@123", "Esha Editor", "editor", "premium"),
             ("inspector@bydiq.com", "Inspector@123", "Imran Inspector", "inspector", "premium"),
             ("support@bydiq.com", "Support@123", "Sahil Support", "support", "premium"),
             ("customer@bydiq.com", "Customer@123", "Priya Sharma", "customer", "essential"),
             ("premium@bydiq.com", "Premium@123", "Rohan Mehta", "customer", "premium"),
             ("free@bydiq.com", "Free@1234", "Neha Free", "customer", "free")]
    for email, pw, name, role, plan in users:
        await db.users.update_one({"email": email}, {"$set": {"password_hash": hash_pw(pw), "role": role, "name": name, "plan": plan, "active": True,
                                                              "demo_account": True, "inspection_restricted": False,
                                                              "plan_expires_at": (now + timedelta(days=30)) if plan != "free" else None},
                                                     "$setOnInsert": {"id": str(uuid.uuid4()), "email": email, "phone": "+919800000000",
                                                                      "city": "Navi Mumbai", "prefs": {**DEFAULT_PREFS, "whatsapp_consent": True},
                                                                      "created_at": now}}, upsert=True)
    cust = await db.users.find_one({"email": "customer@bydiq.com"})
    await db.favourites.delete_many({"user_id": cust["id"]})
    await db.requirements.delete_many({"user_id": cust["id"]})
    for col in ("inspections", "incidents", "kyc", "approvals", "verifications", "notify_keys"):
        await db[col].delete_many({})
    for pid in ("THN-GBR-011", "NAV-ULW-033"):
        p = await db.properties.find_one({"piq_id": pid})
        await db.favourites.insert_one({"id": str(uuid.uuid4()), "user_id": cust["id"], "property_id": p["id"], "price_at_save": p["price"], "added_at": now})
    await db.requirements.insert_one({"id": str(uuid.uuid4()), "user_id": cust["id"], "name": "Family home in Ulwe", "purpose": "personal_home",
                                      "city": "Navi Mumbai", "locality": "Ulwe", "category": "residential", "sub_type": None, "bhk": 2,
                                      "min_budget": 4e6, "max_budget": 7e6, "min_area": 650, "max_area": 1100, "area_basis": "carpet",
                                      "parking": 1, "condition": None, "ready_to_move": False, "listing_pref": "auction", "active": True, "created_at": now})
    if not await db.subscriptions.find_one({"user_id": cust["id"]}):
        await db.subscriptions.insert_one({"id": str(uuid.uuid4()), "user_id": cust["id"], "user_email": cust["email"], "plan": "essential",
                                           "status": "active", "auto_renew": True, "current_period_start": now,
                                           "current_period_end": now + timedelta(days=30), "created_at": now})
        await db.payments.insert_one({"id": str(uuid.uuid4()), "user_id": cust["id"], "user_email": cust["email"], "plan": "essential",
                                      "amount": 850, "gst_included": 129.66, "status": "paid", "mode": "mock", "order_id": "mock_order_seed",
                                      "payment_id": "mock_pay_seed", "invoice_no": f"BYD/{now.year}/10000", "created_at": now})
    print("Seed complete:", await db.properties.count_documents({}), "properties,", await db.auction_events.count_documents({}), "auction events,",
          await db.comparables.count_documents({}), "comparables,", await db.articles.count_documents({}), "articles")


if __name__ == "__main__":
    asyncio.run(main())
