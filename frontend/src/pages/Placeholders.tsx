import { Button, EmptyState } from "../components/ui";

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <EmptyState title="Page not found" message="That page doesn't exist." action={<Button to="/app/explore">Go to Explore</Button>} />
    </div>
  );
}
