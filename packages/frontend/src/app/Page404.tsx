import { Link } from '@tanstack/react-router';
import { Button, Result } from 'antd';
import { tr } from '@/lib/i18n';

export default function Page404() {
  return (
    <Result
      status="404"
      title={tr('Page not found')}
      subTitle={tr('The page you are looking for does not exist.')}
      extra={
        <Link to="/people">
          <Button type="primary">{tr('Go to People')}</Button>
        </Link>
      }
    />
  );
}
