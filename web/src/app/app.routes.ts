import type { Routes } from '@angular/router';
import { signedIn } from './core/auth';
import { HomePage } from './home/home-page';

const accountPage = () => import('./account/account-page').then((file) => file.AccountPage);
const ownerPage = () => import('./owner/owner-page').then((file) => file.OwnerPage);

export const routes: Routes = [
  { path: '', component: HomePage, title: 'Vigia: o farol avisa quando seu site cai' },
  { path: 'entrar', loadComponent: accountPage, title: 'Entrar | Vigia' },
  { path: 'criar-conta', loadComponent: accountPage, data: { creating: true }, title: 'Criar conta | Vigia' },
  { path: 'vila', loadComponent: ownerPage, canActivate: [signedIn], title: 'Minha vila | Vigia' },
  { path: 'vila/:id', loadComponent: ownerPage, canActivate: [signedIn], title: 'Minha vila | Vigia' },
  {
    path: 'p/:slug',
    loadComponent: () => import('./public/public-page').then((file) => file.PublicPage),
    title: 'Situação dos sites | Vigia',
  },
  { path: '**', redirectTo: '' },
];
