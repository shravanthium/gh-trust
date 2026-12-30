"""Independent approvals must cover the exact head being evaluated."""

from . import ghapi


def fetch_reviews(repo, pr):
    """Read all reviews in chronological order, or fail closed on an API error."""
    path = f"repos/{repo}/pulls/{pr}/reviews?per_page=100"
    reviews, page = [], 1
    while True:
        status, batch = ghapi.api(path if page == 1 else f"{path}&page={page}")
        if status != 200 or not isinstance(batch, list):
            return False, []
        reviews.extend(batch)
        if len(batch) < 100:
            return True, reviews
        page += 1


def independent_approvers(pr, reviews):
    """Only count each reviewer's latest decisive review of the current head.

    GitHub lists reviews chronologically. Comments and pending reviews do not
    revoke approval. Missing commit or identity evidence cannot count.
    """
    head = (pr.get("head") or {}).get("sha")
    author = (pr.get("user") or {}).get("login")
    if not head or not author:
        return []
    approved = set()
    for review in reviews:
        user = review.get("user") or {}
        login = user.get("login")
        if not login or login == author or user.get("type") != "User":
            continue
        state = review.get("state")
        if state in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            approved.discard(login)
            if state == "APPROVED" and review.get("commit_id") == head:
                approved.add(login)
    return sorted(approved)
