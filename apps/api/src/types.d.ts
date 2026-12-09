// Request-scoped values set by middleware. `userId` is present after `requireAuth`.
declare namespace Express {
  interface Locals {
    userId?: string;
  }
}
