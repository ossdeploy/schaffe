import { Link } from '@tanstack/react-router';
import { Button, Result } from 'antd';

export default function Page404() {
  return (
    <Result
      status="404"
      title="Page not found"
      subTitle="The page you are looking for does not exist."
      extra={
        <Link to="/people">
          <Button type="primary">Go to People</Button>
        </Link>
      }
    />
  );
}
