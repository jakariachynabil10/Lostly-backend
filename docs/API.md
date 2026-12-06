# Lostly API

Base URL: `/api`. JSON success/error responses use `success`, `message`, `data` or `errors` as appropriate.

| Method | Path | Auth / role | Request | Response summary |
|---|---|---|---|---|
| GET | `/health` | public | none | Backend health |
| GET | `/ready` | public | none | Database readiness |
| POST | `/auth/register` | public | name, email, password | Register; verification sent |
| POST | `/auth/login` | public | email, password | Access and refresh tokens |
| POST | `/auth/refresh` | public | refresh token body/header | Rotated token pair |
| POST | `/auth/logout` | public | refresh token | Revoke refresh token |
| POST | `/auth/verify-email` | public | email, code | Verify account |
| POST | `/auth/resend-verification` | public | email | Resend code |
| POST | `/auth/forgot-password` | public | email | Send reset link or code |
| POST | `/auth/reset-password` | public | token, password | Reset password |
| GET | `/auth/me` | USER+ | none | Current profile |
| PUT | `/auth/profile` | USER+ | profile fields | Updated profile |
| PATCH | `/users/me/password` | USER+ | currentPassword, newPassword | Change password |
| POST | `/contact` | public | name, email, subject, message | Submit contact |
| GET | `/public/stats` | public | none | Public aggregate counts |
| GET | `/categories` | public | none | Categories |
| GET | `/categories/admin` | ADMIN | query | Admin categories |
| POST | `/categories` | ADMIN | category fields | Create category |
| PATCH | `/categories/:id` | ADMIN | category fields | Update category |
| DELETE | `/categories/:id` | ADMIN | none | Delete category |
| POST | `/reports/upload` | USER+ | multipart image | Uploaded image URL |
| POST | `/reports` | USER+ | report fields, image URL | Create lost/found report |
| GET | `/reports/my` | USER+ | filters/page/pageSize | Current user's reports |
| GET | `/reports` | public | filters/search/page/pageSize | Paginated report list |
| GET | `/reports/:id` | public | none | Report details |
| PUT | `/reports/:id` | USER+ owner | editable fields | Update report |
| DELETE | `/reports/:id` | USER+ owner | none | Delete report |
| POST | `/matches/report/:reportId/trigger` | USER+ | none | Trigger matching |
| GET | `/matches/report/:reportId` | public/USER | none | Matches for report |
| GET | `/matches/my` | USER+ | page/pageSize | Current user's matches |
| POST | `/claims` | USER+ | matchId | Create claim |
| GET | `/claims` | USER+ | status/page/pageSize | Paginated claims |
| GET | `/claims/:id` | USER+ | none | Claim details |
| PATCH | `/claims/:id` | USER+ party | action and optional fields | Update, flag, or action claim |
| POST | `/verification/questions/:claimId` | finder/party | questions | Create questions |
| POST | `/verification/answers/:claimId` | claimant | answers | Submit answers |
| PATCH | `/verification/answers/:answerId/review` | finder/party | reviewStatus | Review answer |
| GET | `/dashboard/stats` | USER+ | none | Dashboard counts |
| GET | `/dashboard/activity` | USER+ | page/pageSize | Recent activity |
| GET | `/notifications` | USER+ | page/pageSize | Paginated notifications |
| GET | `/notifications/unread-count` | USER+ | none | Unread count |
| PATCH | `/notifications/read-all` | USER+ | none | Mark all read |
| PATCH | `/notifications/:id/read` | USER+ | none | Mark notification read |
| GET | `/staff/overview` | MODERATOR+ | none | Staff overview |
| GET | `/staff/reports` | MODERATOR+ | filters/page/pageSize | Staff report list |
| GET | `/staff/reports/:id` | MODERATOR+ | none | Staff report |
| PATCH | `/staff/reports/:id` | MODERATOR+ | action/fields | Moderate report |
| GET | `/staff/claims` | MODERATOR+ | filters/page/pageSize | Staff claims |
| GET | `/staff/claims/:id` | MODERATOR+ | none | Staff claim |
| PATCH | `/staff/claims/:id` | MODERATOR+ | action/fields | Moderate claim |
| GET | `/staff/matches` | MODERATOR+ | filters/page/pageSize | Staff matches |
| GET | `/staff/users` | MODERATOR+ | search/page/pageSize | Staff users |
| GET | `/staff/users/:id` | MODERATOR+ | none | Staff user |
| GET | `/staff/trust-overview` | MODERATOR+ | none | Trust overview |
| GET | `/staff/notes` | MODERATOR+ | target filters/page | Staff notes |
| POST | `/staff/notes` | MODERATOR+ | targetId, targetType, body | Add staff note |
| GET | `/staff/suspicious-activities` | MODERATOR+ | filters/page/pageSize | Suspicious activity |
| GET | `/staff/suspicious-activities/:id` | MODERATOR+ | none | Activity details |
| POST | `/staff/suspicious-activities/:id/review` | MODERATOR+ | status/notes | Review activity |
| GET | `/admin/stats` | ADMIN | none | Admin statistics |
| GET | `/admin/settings` | ADMIN | none | System settings |
| PATCH | `/admin/settings` | ADMIN | settings object | Update settings |
| POST | `/admin/trust/review` | ADMIN | userId, fields | Trust review |
| PATCH | `/admin/trust/:userId` | ADMIN | status/score/reason | Set trust status |
| GET | `/trust/me` | USER+ | none | Own trust |
| GET | `/trust/:userId` | USER+ | none | Public trust summary |
| GET | `/trust/:userId/history` | MODERATOR+ | page/pageSize | Trust history |
| POST | `/users/:id/report` | USER+ | reason/details/claimId | Report a user |
