"""SFPD incident report rows are assigned to the October 2026 districts before aggregation.

Two merchant signals (../plan.md D1):
  • shoplifting — Larceny Theft - Shoplifting (the enforcement-reflexive core signal)
  • commercial  — Burglary-Commercial + Robbery-Commercial, lumped (../plan.md §3.2)

Each is read on two axes (../plan.md §3.5 / D7):
  • reported = victim/business reports  → resolution = 'Open or Active'   (good = down)
  • arrests  = enforcement actions       → resolution = 'Cite or Arrest Adult' (good = up)
"""

DATASET = "wg3w-h783"
DOMAIN = "data.sf.gov"
DISTRICTS = ["Northern", "Central", "Mission", "Tenderloin",
             "Southern", "Bayview", "Park", "Richmond", "Ingleside", "Taraval"]
DATE_COL = "incident_date"
# Start in 2021: 2020 (pandemic store closures) distorted both retail theft and the citywide
# denominators, so it's excluded as an anomalous baseline; 2018–19 dropped with it for a clean,
# continuous post-pandemic window (../plan.md D13).
HISTORY_START = "2021-01-01"

# Resolution buckets → the two axes. Other resolutions (Exceptional, Unfounded) are
# negligible for Northern and intentionally excluded from both axes.
RES_REPORTED = "Open or Active"
RES_ARREST = "Cite or Arrest Adult"

SIGNALS = {
    "shoplifting": {
        "label": "Shoplifting",
        "desc": "Theft of goods from a store (Larceny Theft – Shoplifting)",
        "where": "incident_subcategory = 'Larceny Theft - Shoplifting'",
        "why": "More police patrols can lead to more citations or arrests even if the amount of "
               "shoplifting stays the same. The shoplifting total includes only reports marked “Open or Active.”",
    },
    "commercial": {
        "label": "Commercial burglary & robbery",
        "desc": "Break-ins at businesses (Burglary – Commercial) and thefts involving force or threats (Robbery – Commercial).",
        "where": "incident_subcategory in('Burglary - Commercial','Robbery - Commercial')",
        "why": "A district may have only a few reports of either crime in a month. "
               "Combining them makes it easier to see changes over time.",
        "components": {
            "burglary": "incident_subcategory = 'Burglary - Commercial'",
            "robbery": "incident_subcategory = 'Robbery - Commercial'",
        },
    },
    # Vehicle theft is CONTEXT, not a committed KR (see ../plan-property-crime-expansion.md decision #1).
    # It is a major property-crime driver — Northern volume rivals shoplifting and it is falling city-wide —
    # and, being almost entirely victim-reported, it fits the enforcement-robust axis. Unlike the merchant
    # signals it has no meaningful arrests axis (MVT arrests are near-zero), so the card suppresses arrests.
    "vehicle": {
        "label": "Motor vehicle theft reports by recorded location",
        "desc": "These reports include attempted thefts and recovered vehicles. A vehicle stolen "
                "outside San Francisco can appear here if police found it in the city.",
        "where": "incident_category = 'Motor Vehicle Theft'",
        "context_only": True,          # not a KR; header does not badge it KR3
        "no_arrests": True,            # app.js suppresses the arrests context block for this card
        "reported_label": "Motor vehicle theft reports",   # primary-stat eyebrow (not "…by businesses")
        "noun": "motor vehicle theft reports",             # verdict copy: "Fewer vehicles reported stolen…"
        "why": "Vehicle theft provides context for the two goals. A report may list the district "
               "where someone found the vehicle, even if the theft happened elsewhere.",
        # Powers the Vehicle theft DETAIL section (../plan-property-crime-expansion.md workstream B):
        # vehicle-type mix, hour-of-day, and all-time top intersections — all over the full 2018→present
        # history (stated on the section) for stable percentages, unlike the 2021-onward card window.
        "detail": {
            "start": "2018-01-01",
            # incident_description → coarse vehicle type. Recovered/attempted rows carry no type and are
            # excluded from the mix (≈18% of all MVT), which the section states explicitly.
            "types": {
                "Vehicle, Stolen, Auto": "auto",
                "Vehicle, Stolen, Truck": "truck",
                "Vehicle, Stolen, Motorcycle": "motorcycle",
                "Vehicle, Stolen, Other Vehicle": "other",
                "Vehicle, Stolen, Mobile Home or House Trailer": "other",
                "Vehicle, Stolen, Bus": "other",
            },
        },
    },
}

# Excluded category — surfaced as a visible dashboard footnote (../plan.md D9).
EXCLUDED = [{
    "code": "Theft from Merchant or Library",
    "where": "incident_description = 'Theft from Merchant or Library'",
    "reason": "Police use this code less often than they used to. A drop in its use could reflect "
              "a change in how police classify thefts.",
    "why": "The yearly counts show how often police used this code. They don’t show how many "
           "of those cases police would classify as shoplifting today.",
}]
