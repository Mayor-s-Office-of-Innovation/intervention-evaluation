"""Use the same display name for a block and its searchable source markers."""
import re


def clean_loc(value):
    text = str(value).strip()
    if text.upper().startswith("INTERSECTION "):
        streets = re.sub(r"^intersection\s+(?:of\s+)?", "", text, flags=re.I)
        streets = re.split(r",\s*SAN FRANCISCO\b", streets, maxsplit=1, flags=re.I)[0]
        return " / ".join(p.strip() for p in re.split(r",|\s+and\s+", streets, flags=re.I) if p.strip())
    return re.sub(r"\s*\\\s*", " / ", text.split(",")[0].strip())
