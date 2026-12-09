interface Issue {
  path: readonly PropertyKey[];
  message: string;
}

/** Field name -> first message, so each input can show one clear error. */
export function fieldErrorsFrom(issues: readonly Issue[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.') || '_';
    errors[key] ??= issue.message;
  }
  return errors;
}
