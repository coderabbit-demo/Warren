#!/usr/bin/env python3
"""Check workshop links against the current body files."""
from pathlib import Path
from urllib.parse import parse_qs, urlparse
import re

root = Path(__file__).resolve().parents[2]
text = (root / "WORKSHOP.md").read_text()
urls = re.findall(r"\[Open pull request\]\((https://[^)]+)\)", text)
if len(urls) != 20:
    raise SystemExit(f"Expected twenty links, found {len(urls)}")
for pair in range(1, 11):
    for label, title, body_file, branch in (
        ("Review", "Add partial refunds API", "partial-refunds.md", f"dec-2026/pair-{pair}/partial-refunds"),
        ("Explain", "Migrate payments to provider adapter with PayGrid V2 support", "provider-v2.md", f"dec-2026/pair-{pair}/migrate-payment-provider-v2"),
    ):
        url = urls[2 * (pair - 1) + (0 if label == "Review" else 1)]
        parsed = urlparse(url)
        query = parse_qs(parsed.query)
        expected_body = (root / "scripts/workshop/pr-bodies" / body_file).read_text()
        if label == "Review":
            expected_body = expected_body.replace("Closes #1", "Refs #18")
        if (
            len(url) >= 8000
            or parsed.path != f"/coderabbit-demo/Warren/compare/main...{branch}"
            or query.get("quick_pull") != ["1"]
            or query.get("title") != [title]
            or query.get("body") != [expected_body]
        ):
            raise SystemExit(f"Link check failed for pair {pair} {label}")
print("Workshop links: twenty titles and bodies verified")
