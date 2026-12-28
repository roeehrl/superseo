/** `/sign-in/invitation`: chapter 18a section 7.1. It comes from `packages/screens/src/session/sign-in`. */
import { defineScreen } from '@superseo/screens/define';
import { InvitationPage } from '@superseo/screens/session/sign-in';

export default defineScreen('SignInInvitation', {
  Component: InvitationPage,
  title: (t) => t('screen.SignIn'),
});
