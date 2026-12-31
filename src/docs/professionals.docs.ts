/**
 * @swagger
 * tags:
 *   name: Professionals
 *   description: Professional authentication and profile
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     ReminderSettingsData:
 *       type: object
 *       required: [reminderTemplate, effectiveTemplate]
 *       properties:
 *         reminderTemplate:
 *           type: string
 *           nullable: true
 *           description: Custom template, or null when the default is in use.
 *         effectiveTemplate:
 *           type: string
 *           example: "Your appointment is at {time}."
 *     ReminderSettingsResponse:
 *       type: object
 *       required: [ok, status, data]
 *       properties:
 *         ok:
 *           type: boolean
 *         status:
 *           type: integer
 *         data:
 *           $ref: '#/components/schemas/ReminderSettingsData'
 *     ReminderPreviewResponse:
 *       type: object
 *       required: [ok, status, data]
 *       properties:
 *         ok:
 *           type: boolean
 *         status:
 *           type: integer
 *         data:
 *           type: object
 *           required: [message, encoding, units, segments, withinLimit]
 *           properties:
 *             message:
 *               type: string
 *             encoding:
 *               type: string
 *               enum: [GSM-7, UCS-2]
 *             units:
 *               type: integer
 *               description: GSM-7 septets or Unicode UTF-16 code units.
 *             segments:
 *               type: integer
 *               description: Estimated SMS segments; provider settings and carriers may affect billing.
 *             withinLimit:
 *               type: boolean
 */

/**
 * @swagger
 * /api/v1/professionals/reminder-settings:
 *   get:
 *     summary: Get the authenticated professional's reminder template
 *     tags: [Professionals]
 *     responses:
 *       200:
 *         description: Custom and effective templates
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ReminderSettingsResponse'
 *       401:
 *         description: Authentication required
 *   patch:
 *     summary: Update the reminder template or restore the default
 *     tags: [Professionals]
 *     description: >
 *       Requires the x-csrf-token header. The template must contain exactly
 *       one {time} and no other brace placeholders. Time is rendered in
 *       Europe/Sofia. The rendered message must fit one SMS segment (160
 *       GSM-7 septets or 70 Unicode UTF-16 units). The current template
 *       applies when reminders are sent, including for existing appointments.
 *     parameters:
 *       - in: header
 *         name: x-csrf-token
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: false
 *             required: [reminderTemplate]
 *             properties:
 *               reminderTemplate:
 *                 type: string
 *                 nullable: true
 *                 description: Set to null to restore the default.
 *                 example: "Your appointment is at {time}."
 *     responses:
 *       200:
 *         description: Saved reminder settings
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ReminderSettingsResponse'
 *       400:
 *         description: Invalid template or rendered message exceeds one segment
 *       401:
 *         description: Authentication required
 *       403:
 *         description: CSRF token missing or invalid
 */

/**
 * @swagger
 * /api/v1/professionals/reminder-settings/preview:
 *   post:
 *     summary: Preview a reminder for an owned appointment without sending
 *     tags: [Professionals]
 *     description: >
 *       Omit reminderTemplate for the saved setting, pass null for the
 *       default, or pass a string for an unsaved draft. An oversized but
 *       structurally valid draft is returned with withinLimit false. The
 *       estimated segment count may differ from actual provider billing.
 *     parameters:
 *       - in: header
 *         name: x-csrf-token
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: false
 *             required: [appointmentId]
 *             properties:
 *               appointmentId:
 *                 type: string
 *                 example: 65f1b9e9d02c9a0012c5c9a1
 *               reminderTemplate:
 *                 type: string
 *                 nullable: true
 *                 example: "Your appointment is at {time}."
 *     responses:
 *       200:
 *         description: Rendered message and estimated SMS segments
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ReminderPreviewResponse'
 *       400:
 *         description: Invalid appointment ID or template
 *       401:
 *         description: Authentication required
 *       403:
 *         description: CSRF token missing or invalid
 *       404:
 *         description: Appointment not found
 */

/**
 * @swagger
 * /api/v1/professionals/register:
 *   post:
 *     summary: Register a new professional
 *     tags: [Professionals]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: doctor@example.com
 *               password:
 *                 type: string
 *                 minLength: 12
 *                 description: At most 72 UTF-8 bytes; common or compromised passwords are rejected.
 *                 example: securePassword123
 *               profession:
 *                 type: string
 *                 minLength: 1
 *                 example: Dentist
 *     description: >
 *       Creates the account and emails a verification link (valid 24 hours)
 *       via Resend. No session is issued at this point - `data` contains no
 *       token, and no cookies are set. The account must be verified (see
 *       `/verify-email`) before `/login` will succeed; verification also signs
 *       the professional in. Outside production,
 *       `data.verificationToken` also carries the raw token directly, so it
 *       can be verified without needing a real, deliverable inbox.
 *     responses:
 *       201:
 *         description: Professional registered successfully; a verification email has been sent.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [id, email, profession]
 *                   properties:
 *                     id:
 *                       type: string
 *                     email:
 *                       type: string
 *                       format: email
 *                     profession:
 *                       type: string
 *                     verificationToken:
 *                       type: string
 *                       description: Only present when NODE_ENV !== "production".
 */

/**
 * @swagger
 * /api/v1/professionals/login:
 *   post:
 *     summary: Login professional
 *     tags: [Professionals]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: doctor@example.com
 *               password:
 *                 type: string
 *                 minLength: 8
 *                 example: securePassword123
 *     responses:
 *       200:
 *         description: >
 *           Successful login. Issues no token in the response body - the JWT
 *           is set as an httpOnly `token` cookie, a companion `csrfToken`
 *           cookie for CSRF protection on subsequent cookie-authenticated
 *           requests, and an httpOnly `refreshToken` cookie (valid 30 days,
 *           scoped to `/api/v1/professionals`) that `POST /refresh` accepts
 *           to obtain a new `token` once the 1h access token expires.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *       403:
 *         description: Credentials are valid, but the account's email has not been verified yet
 */

/**
 * @swagger
 * /api/v1/professionals/refresh:
 *   post:
 *     summary: Exchange a refresh token for a new access token
 *     tags: [Professionals]
 *     security: []
 *     description: >
 *       Reads the httpOnly `refreshToken` cookie set by `/login` (or a
 *       previous `/refresh` call) and, if it is still valid, issues a new
 *       `token`/`csrfToken`/`refreshToken` cookie triple - rotating the
 *       refresh token on every use, so a previously-used refresh cookie is
 *       immediately rejected afterwards. The refresh token is invalidated by
 *       `/logout` and by a password change/reset. No request body; no CSRF
 *       header required, since this endpoint doesn't require a prior access
 *       token and has no exploitable cross-site effect.
 *     responses:
 *       200:
 *         description: New access/CSRF/refresh cookies issued
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *       401:
 *         description: Missing, invalid, or expired refresh token
 */

/**
 * @swagger
 * /api/v1/professionals/me:
 *   get:
 *     summary: Get current authenticated professional
 *     tags: [Professionals]
 *     security:
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Authenticated user payload returned
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [message, user]
 *               properties:
 *                 message:
 *                   type: string
 *                   example: Protected route accessed
 *                 user:
 *                   type: object
 *                   required: [userId, email]
 *                   properties:
 *                     userId:
 *                       type: string
 *                     email:
 *                       type: string
 *                       format: email
 */

/**
 * @swagger
 * /api/v1/professionals/forgot-password:
 *   post:
 *     summary: Request a password reset email
 *     tags: [Professionals]
 *     security: []
 *     description: >
 *       Always responds with the same generic message whether or not an
 *       account exists for the given email, to avoid revealing account
 *       existence. If the account exists, a reset link (containing a
 *       single-use token valid for 1 hour) is emailed via Resend.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: doctor@example.com
 *     responses:
 *       200:
 *         description: Generic confirmation message
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [message]
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: If an account with that email exists, a password reset link has been sent.
 *       429:
 *         description: Too many password reset requests from this client
 */

/**
 * @swagger
 * /api/v1/professionals/reset-password:
 *   post:
 *     summary: Reset password using a reset token
 *     tags: [Professionals]
 *     security: []
 *     description: >
 *       Consumes the single-use token emailed by forgot-password. On
 *       success, invalidates previous access and refresh tokens. Verified
 *       accounts receive the same three authentication cookies as login;
 *       unverified accounts receive no cookies and must verify their email.
 *       Browser requests must include credentials. The response field
 *       requiresEmailVerification identifies which flow to follow. When false,
 *       userId identifies the reset account; compare it with /me before
 *       treating the browser as signed in.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *               - password
 *             properties:
 *               token:
 *                 type: string
 *                 example: 9f1c2e...64-hex-chars
 *               password:
 *                 type: string
 *                 minLength: 12
 *                 description: At most 72 UTF-8 bytes; common or compromised passwords are rejected.
 *                 example: newSecurePassword123
 *     responses:
 *       200:
 *         description: Password reset; verified accounts receive authentication cookies
 *         headers:
 *           Set-Cookie:
 *             schema:
 *               type: string
 *             description: For verified accounts, access, CSRF, and refresh cookies are sent as separate headers.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   oneOf:
 *                     - type: object
 *                       required: [message, requiresEmailVerification, userId]
 *                       properties:
 *                         message:
 *                           type: string
 *                           example: Password has been reset successfully.
 *                         requiresEmailVerification:
 *                           type: boolean
 *                           enum: [false]
 *                         userId:
 *                           type: string
 *                           description: Account ID to compare with /me.
 *                     - type: object
 *                       required: [message, requiresEmailVerification]
 *                       properties:
 *                         message:
 *                           type: string
 *                           example: Password has been reset successfully. Please verify your email before logging in.
 *                         requiresEmailVerification:
 *                           type: boolean
 *                           enum: [true]
 *       400:
 *         description: Invalid or expired reset token
 */

/**
 * @swagger
 * /api/v1/professionals/verify-email:
 *   post:
 *     summary: Verify email using a verification token
 *     tags: [Professionals]
 *     security: []
 *     description: >
 *       Consumes the single-use token emailed on registration (or by
 *       `/resend-verification`). On success, marks the account verified and
 *       sets the same token, csrfToken, and refreshToken cookies as login.
 *       The link grants account access and must be kept private. Browser
 *       requests must include credentials to accept the cookies. Compare the
 *       returned userId with /me before treating the browser as signed in.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 example: 9f1c2e...64-hex-chars
 *     responses:
 *       200:
 *         description: Email verified and authentication cookies set
 *         headers:
 *           Set-Cookie:
 *             schema:
 *               type: string
 *             description: Access, CSRF, and refresh cookies are sent as separate Set-Cookie headers.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [message, userId]
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: Email verified successfully.
 *                     userId:
 *                       type: string
 *                       description: Account ID to compare with /me.
 *       400:
 *         description: Invalid or expired verification token
 */

/**
 * @swagger
 * /api/v1/professionals/resend-verification:
 *   post:
 *     summary: Resend the email verification link
 *     tags: [Professionals]
 *     security: []
 *     description: >
 *       Always responds with the same generic message whether or not an
 *       account exists for the given email, or whether it's already
 *       verified, to avoid revealing account existence/state. If the
 *       account exists and is not yet verified, a new verification link
 *       (valid 24 hours) is emailed via Resend. Outside production,
 *       `data.verificationToken` also carries the raw token directly when
 *       one was (re)issued, so it can be verified without a real inbox.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 example: doctor@example.com
 *     responses:
 *       200:
 *         description: Generic confirmation message
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [message]
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: If an account with that email exists and is not yet verified, a verification link has been sent.
 *                     verificationToken:
 *                       type: string
 *                       description: Only present outside production, and only when a token was actually (re)issued.
 *       429:
 *         description: Too many verification email requests from this client
 */

/**
 * @swagger
 * /api/v1/professionals/logout:
 *   post:
 *     summary: Log out the current professional
 *     tags: [Professionals]
 *     security:
 *       - cookieAuth: []
 *     description: >
 *       Clears the `token`, `csrfToken`, and `refreshToken` cookies, and
 *       invalidates the stored refresh token server-side so a copy of the
 *       refresh cookie can no longer be used to obtain a new access token.
 *       Requires the `X-CSRF-Token` header (see the parameter below).
 *     parameters:
 *       - in: header
 *         name: X-CSRF-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: >
 *           Must match the `csrfToken` cookie's value, or the request is
 *           rejected with 403.
 *     responses:
 *       200:
 *         description: Logged out successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [message]
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: Logged out
 */

/**
 * @swagger
 * /api/v1/professionals/change-password:
 *   post:
 *     summary: Change password for the authenticated professional
 *     tags: [Professionals]
 *     security:
 *       - cookieAuth: []
 *     description: >
 *       Requires the current password, unlike `/reset-password` - proof of
 *       the credential itself, not just control of the inbox. On success,
 *       invalidates every other outstanding access token and refresh token
 *       (via passwordChangedAt, same as reset-password), then re-issues
 *       fresh `token`/`csrfToken`/`refreshToken` cookies so the caller's own
 *       session stays logged in. Requires the `X-CSRF-Token` header (see the
 *       parameter below). Rate-limited per authenticated user; only failed
 *       attempts (wrong `currentPassword`) count against the limit.
 *     parameters:
 *       - in: header
 *         name: X-CSRF-Token
 *         required: true
 *         schema:
 *           type: string
 *         description: >
 *           Must match the `csrfToken` cookie's value, or the request is
 *           rejected with 403.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - currentPassword
 *               - newPassword
 *             properties:
 *               currentPassword:
 *                 type: string
 *                 example: securePassword123
 *               newPassword:
 *                 type: string
 *                 minLength: 12
 *                 description: At most 72 UTF-8 bytes; common or compromised passwords are rejected. Must differ from currentPassword.
 *                 example: newSecurePassword123
 *     responses:
 *       200:
 *         description: Password changed successfully; fresh auth cookies are set
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [ok, status, data]
 *               properties:
 *                 ok:
 *                   type: boolean
 *                 status:
 *                   type: integer
 *                 data:
 *                   type: object
 *                   required: [message]
 *                   properties:
 *                     message:
 *                       type: string
 *                       example: Password changed successfully.
 *       400:
 *         description: Validation failed (e.g. newPassword too short, or same as currentPassword)
 *       401:
 *         description: currentPassword does not match
 *       429:
 *         description: Too many password change attempts from this account
 */
