/** `/sign-in`: chapter 18a section 7.1. Both apps have the page from `packages/screens/src/session/sign-in`. */
import { defineScreen } from '@superseo/screens/define';
import { SignInPage } from '@superseo/screens/session/sign-in';

export default defineScreen('SignIn', { Component: SignInPage, title: (t) => t('screen.SignIn') });
