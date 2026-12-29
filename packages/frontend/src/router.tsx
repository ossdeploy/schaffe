import { createRootRoute, createRoute, createRouter, Navigate, Outlet, RouterProvider } from '@tanstack/react-router';
import LoginPage from './app/login/page';
import Page404 from './app/Page404';
import PeoplePage from './app/people/page';
import PersonPage from './app/people/[personId]/page';
import OrgUnitsPage from './app/org-units/page';
import OrgUnitPage from './app/org-units/[orgUnitId]/page';
import GrowthTalksPage from './app/growth-talks/page';
import GrowthTalkPage from './app/growth-talks/[talkId]/page';
import AccessPage from './app/access/page';
import ChangesPage from './app/changes/page';
import GoalsPage from './app/goals/page';
import OkrsPage from './app/okrs/page';
import OkrPage from './app/okrs/[okrId]/page';
import PointInTimePage from './app/point-in-time/page';
import RbacPage from './app/rbac/page';
import RetentionPage from './app/retention/page';
import PositionsPage from './app/positions/page';
import PositionPage from './app/positions/[positionId]/page';
import TrainingsPage from './app/trainings/page';
import TrainingPage from './app/trainings/[trainingId]/page';
import { hasDataAccess, useMe } from './api/auth';
import { RequireAuth } from './components/auth/RequireAuth';
import Shell from './components/layout/Shell';
import { validateChangesSearch, validateGoalsSearch, validateGrowthSearch, validateLoginSearch, validateOkrsSearch, validateOrgUnitsSearch, validatePeopleSearch, validatePersonSearch, validatePointInTimeSearch, validatePositionsSearch, validateTrainingsSearch } from './lib/search-params';

const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: Page404,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: validateLoginSearch,
  component: LoginPage,
});

/** Pathless layout: auth guard + app shell for everything except /login. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: () => (
    <RequireAuth>
      <Shell>
        <Outlet />
      </Shell>
    </RequireAuth>
  ),
  notFoundComponent: Page404,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: function Index() {
    return <Navigate to={hasDataAccess(useMe().data) ? '/people' : '/access'} replace />;
  },
});

export const peopleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/people',
  validateSearch: validatePeopleSearch,
  component: PeoplePage,
});

export const personRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/people/$personId',
  validateSearch: validatePersonSearch,
  component: PersonPage,
});

export const orgUnitsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/org-units',
  validateSearch: validateOrgUnitsSearch,
  component: OrgUnitsPage,
});

export const orgUnitRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/org-units/$orgUnitId',
  component: OrgUnitPage,
});

export const growthTalksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/growth-talks',
  validateSearch: validateGrowthSearch,
  component: GrowthTalksPage,
});

export const growthTalkRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/growth-talks/$talkId',
  component: GrowthTalkPage,
});

export const changesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/changes',
  validateSearch: validateChangesSearch,
  component: ChangesPage,
});

const accessRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/access',
  component: AccessPage,
});

const rbacRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/rbac',
  component: RbacPage,
});

const retentionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/retention',
  component: RetentionPage,
});

export const goalsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/goals',
  validateSearch: validateGoalsSearch,
  component: GoalsPage,
});

/** Links from before OKRs moved to /okrs. */
const oldOkrRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/goals/$okrId',
  component: function OldOkr() {
    return <Navigate to="/okrs/$okrId" params={{ okrId: oldOkrRoute.useParams().okrId }} replace />;
  },
});

export const okrsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/okrs',
  validateSearch: validateOkrsSearch,
  component: OkrsPage,
});

export const okrRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/okrs/$okrId',
  component: OkrPage,
});

export const pointInTimeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/point-in-time',
  validateSearch: validatePointInTimeSearch,
  component: PointInTimePage,
});

export const positionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/positions',
  validateSearch: validatePositionsSearch,
  component: PositionsPage,
});

export const positionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/positions/$positionId',
  component: PositionPage,
});

export const trainingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trainings',
  validateSearch: validateTrainingsSearch,
  component: TrainingsPage,
});

export const trainingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/trainings/$trainingId',
  component: TrainingPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([indexRoute, peopleRoute, personRoute, orgUnitsRoute, orgUnitRoute, growthTalksRoute, growthTalkRoute, changesRoute, accessRoute, rbacRoute, retentionRoute, goalsRoute, oldOkrRoute, okrsRoute, okrRoute, positionsRoute, positionRoute, trainingsRoute, trainingRoute, pointInTimeRoute]),
]);

export const router = createRouter({
  routeTree,
  scrollRestoration: true,
  defaultPreload: 'intent',
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

export function AppRouter() {
  return <RouterProvider router={router} />;
}
