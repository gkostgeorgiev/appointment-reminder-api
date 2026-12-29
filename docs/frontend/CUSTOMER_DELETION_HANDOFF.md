# Customer deletion: frontend handoff

## Deployment

The backend changes are implemented, but are not live until the backend is
deployed. The backend operator must run the customer phone index migration
during the maintenance window described in the backend runbook before
deployment. The frontend can ship the `null`/deleted-customer guard first.

## What changed

- Deleting a customer returns `204` and preserves their appointments. It erases
  their name, phone, email and appointment notes from the live database.
- Deletion is blocked by any scheduled appointment with `409 "Cannot delete a
  customer with scheduled appointments. Cancel or complete them first."`
- Deleted customers no longer appear in customer lists, searches or pagination
  totals. Customer GET, PATCH and repeated DELETE return `404`. The phone can
  be reused for a new customer.
- On appointment GET/list, `customer` is one of:
  - An active customer: `{ "_id": "...", "firstName": "...", "lastName": "...", "phone": "...", "email": "..." }`
    (`email` is optional).
  - A deleted customer: `{ "_id": "...", "deleted": true }`.
  - `null` for an appointment whose customer was hard-deleted before this change.
  `deletedAt` is not exposed. Appointment POST/PATCH still return a customer ID.
- `GET /appointments?customer=<deletedId>` returns the deleted customer's
  retained history.
- Creating an appointment for a deleted customer, or PATCHing `customer` to
  one, returns `404 "Customer not found"`.
- Historical appointments remain editable and can change between `completed`,
  `cancelled` and `no-show`. Scheduling one without assigning an active
  customer returns `409 "Cannot schedule an appointment for a deleted customer"`.
  An active customer can be assigned in the same PATCH.

## Frontend actions

1. Guard both `customer: null` and `{ deleted: true }` anywhere appointment
   customers are rendered, including calendar and detail views. Use a
   non-identifying placeholder; do not assume a name or phone exists.
2. Keep historical appointments visible and editable; explain or disable
   scheduling until an active customer is assigned.
3. Refresh customer lists and pagination totals after deletion. Handle the
   scheduled-appointment `409` and customer-not-found `404`.
4. Refresh [api-types.ts](./api-types.ts) and follow [API_GUIDE.md](./API_GUIDE.md)
   and `/docs-json` for the complete contract. The hosted copies update only
   after backend deployment.

Deletion does not erase retained `service` text, provider records, logs or
backups. Retention and health-record obligations require separate review.
