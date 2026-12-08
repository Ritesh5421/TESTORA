import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button, Card, EmptyState } from '../components/ui.js';

export default function NotFoundPage() {
  return (
    <Card>
      <EmptyState
        icon={<Compass className="size-5" />}
        title="Page not found"
        description="The route you requested does not exist in this local workspace."
        action={
          <Link to="/">
            <Button size="sm" variant="primary">
              Back to dashboard
            </Button>
          </Link>
        }
      />
    </Card>
  );
}
