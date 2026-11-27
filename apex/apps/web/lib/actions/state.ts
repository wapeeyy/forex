import type { FieldErrors } from "@/lib/validation";

export interface FormState {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: FieldErrors;
  values?: Record<string, string>;
}
export const initialState: FormState = {};
