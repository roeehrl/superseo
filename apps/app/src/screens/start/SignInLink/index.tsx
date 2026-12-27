/** `/sign-in/link`: chapter 18a section 7.1. Both apps have the page from `packages/screens/src/session/sign-in`. */
import { defineScreen } from '@superseo/screens/define';
import { LinkPage } from '@superseo/screens/session/sign-in';

export default defineScreen('SignInLink', { Component: LinkPage, title: (t) => t('screen.SignIn') });
