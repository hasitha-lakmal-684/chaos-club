import { inject } from '@angular/core';
import { Router, type CanActivateFn, type Routes } from '@angular/router';
import { SessionService } from './core/session.service';

const signedIn: CanActivateFn = async () => {
  // inject() only works synchronously in the guard's injection context, so resolve
  // everything before the first await.
  const session = inject(SessionService);
  const router = inject(Router);
  return (await session.load()) ? true : router.createUrlTree(['/login']);
};

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login.component').then((m) => m.LoginComponent), title: 'Chaos Club' },
  { path: '', canActivate: [signedIn], loadComponent: () => import('./pages/home.component').then((m) => m.HomeComponent), title: 'Chaos Club' },
  {
    path: 'games/:gameId',
    canActivate: [signedIn],
    loadComponent: () => import('./pages/game.component').then((m) => m.GameComponent),
    title: 'Chaos Club: Expedition',
  },
  {
    path: 'events/:eventId',
    canActivate: [signedIn],
    loadComponent: () => import('./pages/event.component').then((m) => m.EventComponent),
    title: 'Chaos Club: Event',
  },
  { path: '**', redirectTo: '' },
];
