---
id: POL-01
title: Access Control Policy
controls: org_2fa, admin_access, workflow_default_perms, workflow_perms_declared
---
# Access Control Policy (POL-01)

**Owner:** Head of Engineering · **Review:** annually · **SOC 2:** CC6.1, CC6.2, CC6.3

1. Everyone with access to source code or production must use multi-factor authentication (2FA).
2. Access follows least privilege. Repository admin rights are limited to at most 3 people.
3. CI/CD tokens are read-only by default; each workflow declares only the permissions it needs.
4. User access is reviewed quarterly by system owners. Leavers lose access within 24 hours.
