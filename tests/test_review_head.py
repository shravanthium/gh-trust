"""Offline regression tests for approvals after a PR update."""
import unittest
from unittest.mock import patch

from trust import gate, provenance, reviews


def reviewer(login="reviewer", state="APPROVED", commit_id="new", kind="User"):
    return {"user": {"login": login, "type": kind}, "state": state, "commit_id": commit_id}


class HeadApprovalTests(unittest.TestCase):
    def setUp(self):
        self.pr = {"number": 1, "title": "Change", "user": {"login": "author", "type": "User"},
                   "head": {"sha": "new"}, "additions": 1}
        self.files = [{"filename": "src/auth/login.py", "patch": "+safe change"}]

    def decide(self, reviews, pr=None):
        return gate.decide(pr or self.pr, self.files, reviews, "offline")

    def test_stale_approval_blocks_high_risk(self):
        decision = self.decide([reviewer(commit_id="old")])
        self.assertFalse(decision["allowed"])
        self.assertEqual(decision["approvers"], [])

    def test_current_head_approval_allows_high_risk(self):
        decision = self.decide([reviewer(commit_id="old"), reviewer()])
        self.assertTrue(decision["allowed"])
        self.assertEqual(decision["approvers"], ["reviewer"])

    def test_missing_head_or_review_commit_does_not_count(self):
        for pr, review in [(dict(self.pr, head={}), reviewer()), (self.pr, reviewer(commit_id=None))]:
            with self.subTest(pr=pr, review=review):
                self.assertFalse(self.decide([review], pr)["allowed"])

    def test_comment_does_not_revoke_approval_and_changes_request_does(self):
        self.assertTrue(self.decide([reviewer(), reviewer(state="COMMENTED")])["allowed"])
        self.assertFalse(self.decide([reviewer(), reviewer(state="CHANGES_REQUESTED")])["allowed"])

    def test_approval_then_dismissal_blocks(self):
        self.assertFalse(self.decide([reviewer(), reviewer(state="DISMISSED")])["allowed"])

    def test_self_or_bot_cannot_approve(self):
        self.assertFalse(self.decide([reviewer(login="author"), reviewer(kind="Bot")])["allowed"])

    def test_pagination_checks_later_decisive_review(self):
        first_page = [reviewer()] + [reviewer(state="COMMENTED")] * 99
        with patch("trust.reviews.ghapi.api", side_effect=[
            (200, first_page), (200, [reviewer(state="CHANGES_REQUESTED")])
        ]) as api:
            ok, history = reviews.fetch_reviews("example/repo", 1)
        self.assertTrue(ok)
        self.assertEqual(api.call_args_list[1].args[0],
                         "repos/example/repo/pulls/1/reviews?per_page=100&page=2")
        self.assertFalse(self.decide(history)["allowed"])

    def test_failed_later_page_cannot_supply_partial_approval(self):
        with patch("trust.reviews.ghapi.api", side_effect=[
            (200, [reviewer()] * 100), (403, None)
        ]):
            ok, history = reviews.fetch_reviews("example/repo", 1)
        self.assertFalse(ok)
        self.assertEqual(history, [])
        self.assertFalse(self.decide(history)["allowed"])

    def test_low_risk_still_needs_no_approval(self):
        decision = gate.decide(self.pr, [{"filename": "docs/readme.md"}], [], "offline")
        self.assertTrue(decision["allowed"])
        self.assertEqual(decision["tier"], "low")

    def test_provenance_reports_stale_approval_as_not_approved(self):
        with patch("trust.provenance.ghapi.api", side_effect=[(200, self.pr), (200, [reviewer(commit_id="old")])]):
            status, approvers, author = provenance.check_review("example/repo", 1)
        self.assertEqual((status, approvers, author), ("not-approved", [], "author"))


if __name__ == "__main__":
    unittest.main()
