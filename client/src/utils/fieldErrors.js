// Turns the server's validation details [{ field, message }] into { fieldName: message }
// so each message can be shown under its own input.
export function toFieldErrors(details) {
  const errors = {};
  for (const { field, message } of details ?? []) {
    if (field && !errors[field]) errors[field] = message;
  }
  return errors;
}
