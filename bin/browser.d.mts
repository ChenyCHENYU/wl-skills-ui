type Layout = {
  rendered: boolean;
  locks: string[];
  viewport: { width: number; height: number };
  target: { width: number; height: number; scrollWidth: number; scrollHeight: number };
  document: { overflowX: number; overflowY: number };
  scrollParents: { depth: number; overflowX: number; overflowY: number }[];
};
/** Pass to Playwright locator.evaluate() for a geometry-only snapshot. */
export function measureLayout(element: Element): Layout;
export function compareLayout(before: Layout, after: Layout, tolerance?: number):
  | { status: "incomparable"; reason: string; changes?: undefined }
  | { status: "changed" | "stable"; changes: { field: string; before: number; after: number }[]; reason?: undefined };

type Scenario = {
  scenario: string;
  projectRoot?: string;
  runId?: string;
  /** Extra project-relative source files for freshness only, never scan/write targets. */
  sources?: readonly string[];
};
type Receipt = { runId: string; executionStatus: string; validationStatus: "passed"; receiptPath: string };
type LayoutLocator = { evaluate(fn: typeof measureLayout): Promise<ReturnType<typeof measureLayout>> };
type PageMarker = LayoutLocator & { isVisible(): Promise<boolean> };
type StateValue = string | number | boolean | null;
type PageState = Record<string, StateValue | readonly StateValue[]>;

/** Exercise a round trip in the calling browser test. Throws if geometry does not recover. */
export function checkLayout(
  locator: LayoutLocator,
  exercise: () => Promise<void>,
  options: Scenario,
): Promise<Receipt>;

/** Verify exclusive A → B → A visibility, layout and optional state. Wait for rendering in open/back. */
export function checkJourney(
  origin: PageMarker,
  destination: PageMarker,
  actions: {
    open: () => Promise<void>;
    back: () => Promise<void>;
    state?: () => PageState | Promise<PageState>;
  },
  options: Scenario,
): Promise<Receipt>;

/** Verify hidden ↔ visible or enabled ↔ disabled. The caller waits for the user-visible operation to finish. */
export function checkInteraction(
  locator: { isVisible(): Promise<boolean>; isEnabled(): Promise<boolean> },
  exercise: () => Promise<void>,
  options: Scenario & { to: "visible" | "hidden" | "enabled" | "disabled" },
): Promise<Receipt>;

type Marker = { isVisible(): Promise<boolean> };
type FormValue = StateValue | readonly FormValue[] | { readonly [key: string]: FormValue };
type FormState = Record<string, FormValue>;
type FormReader = () => FormState | Promise<FormState>;

/** Observe one rejected save and an explicit successful retry in an isolated browser test. */
export function checkSubmission(
  save: Marker & { isEnabled(): Promise<boolean> },
  flow: {
    validation: Marker;
    failure: Marker;
    /** Cumulative count of writes to the tested operation, including retries. */
    requests: () => number | Promise<number>;
    draft: FormReader;
    result: FormReader;
    /** Expected displayed fields, defaults to the valid draft. */
    expected?: FormState;
    invalid: () => Promise<void>;
    edit: () => Promise<void>;
    /** Wait until one write is pending, without releasing it. */
    submit: () => Promise<void>;
    reject: () => Promise<void>;
    /** Explicit user action, wait until the second write is pending. */
    retry: () => Promise<void>;
    resolve: () => Promise<void>;
  },
  options: Scenario,
): Promise<Receipt>;

/** A lost acknowledgement permits readback only. Even a matching result cannot prove the write. */
export function checkUncertainSubmission(
  save: Marker & { isEnabled(): Promise<boolean> },
  flow: {
    uncertainty: Marker;
    /** Marker after readback, defaults to uncertainty when the warning persists. */
    observed?: Marker;
    success: Marker;
    requests: () => number | Promise<number>;
    reads: () => number | Promise<number>;
    draft: FormReader;
    result: FormReader;
    expected?: FormState;
    submit: () => Promise<void>;
    lose: () => Promise<void>;
    reread: () => Promise<void>;
  },
  options: Scenario,
): Promise<Receipt & { businessOutcome: "unknown" }>;
