export const PROTECTED_FIELDS = [
  "id",
  "user_id",
  "role",
  "is_admin",
  "credits",
  "paid_credits",
  "total_credits",
  "free_credits_granted",
  "free_credits_used",
  "payment_status",
  "created_at",
  "updated_at"
] as const;

type UnknownRecord = Record<string, unknown>;

export class UnexpectedFieldsError extends Error {
  fields: string[];

  constructor(fields: string[]) {
    super("Unexpected fields in request");
    this.name = "UnexpectedFieldsError";
    this.fields = fields;
  }
}

function isPlainObject(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function pickAllowedFields<T extends UnknownRecord>(body: unknown, allowedFields: readonly string[]): Partial<T> {
  if (!isPlainObject(body)) return {};

  return allowedFields.reduce<Partial<T>>((picked, field) => {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      (picked as UnknownRecord)[field] = body[field];
    }

    return picked;
  }, {});
}

export function rejectUnexpectedFields(body: unknown, allowedFields: readonly string[]) {
  if (!isPlainObject(body)) {
    throw new UnexpectedFieldsError(["<non_object_body>"]);
  }

  const allowed = new Set(allowedFields);
  const unexpected = Object.keys(body).filter((field) => !allowed.has(field));

  if (unexpected.length) {
    throw new UnexpectedFieldsError(unexpected);
  }
}

export function assertNoProtectedFields(body: unknown) {
  if (!isPlainObject(body)) return;

  const protectedFields = new Set<string>(PROTECTED_FIELDS);
  const found = Object.keys(body).filter((field) => protectedFields.has(field));

  if (found.length) {
    throw new UnexpectedFieldsError(found);
  }
}

export function validateAllowedBody(body: unknown, allowedFields: readonly string[]) {
  assertNoProtectedFields(body);
  rejectUnexpectedFields(body, allowedFields);
}

export function unexpectedFieldsResponse(error: unknown) {
  if (error instanceof UnexpectedFieldsError) {
    return Response.json(
      {
        error: "Unexpected fields in request",
        fields: error.fields
      },
      { status: 400 }
    );
  }

  return null;
}
