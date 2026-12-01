---
id: POL-02
title: Change Management Policy
controls: branch_protection, required_reviews, codeowners, change_history
---
# Change Management Policy (POL-02)

**Owner:** Head of Engineering · **Review:** annually · **SOC 2:** CC8.1

1. All changes reach production through a pull request.
2. Every pull request needs at least one approval from someone other than the author.
3. Production branches are protected; direct pushes and force-pushes are blocked.
4. CODEOWNERS names an accountable reviewer for every part of the codebase.
5. Emergency changes may bypass review only with a written justification, reviewed within 2 business days.
6. Git history is the audit trail: author, time and linked pull request for every change.
