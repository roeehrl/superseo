/** What stands around every screen. Chapter 18a sections 1 to 3, chapter 18b sections 5.0 and 6.0. */
import {
  AnchorProvider,
  createAnchorRegistry,
  Eyebrow,
  Grow,
  Logo,
  OverlayInset,
  Row,
  Text,
  ThemeProvider,
  useAnchorRegistry,
  useInsets,
  useTheme,
  type Width,
} from '@superseo/ui';
import { Graticule } from '@superseo/ui/charts';
import { createContext, type ReactNode, type RefObject, useContext, useRef, useState } from 'react';
import { type HostInstance, Pressable, useWindowDimensions, View } from 'react-native';
import { AgentProvider, LinkedBar, ScrolledPage, useAgentPage } from '../agent/index.ts';
import { CallProvider } from '../call/context.tsx';
import {
  CompanionButton,
  CompanionProvider,
  CompanionSurface,
  useCompanionDockedOpen,
} from '../companion/index.ts';
import type { ScreenInfo } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { InsideMainContext } from '../define/page.tsx';
import { usePlace } from '../define/place.tsx';
import { PaletteProvider } from '../palette/context.tsx';
import { usePreferences, useSession } from '../session/use-session.ts';
import { type MenuCounts, useAdminCounts, useMainCounts } from './counts.ts';
import { KillLine } from './kill-line.tsx';
import { relatedOf } from './menu.ts';
import { createPageFrame, PageFrameProvider, usePageBare } from './page-frame.tsx';
import { PauseLine } from './pause-line.tsx';
import { PhoneShell } from './phone.tsx';
import { ProductHead, useNamedProduct } from './product-head.tsx';
import { productKeyOf, useProducts } from './products.ts';
import { RelatedTabs } from './related.tsx';
import { SideMenu } from './side-menu.tsx';
import { StepLadder } from './step-ladder.tsx';
import { Suspended, SuspendedNote, useSuspension } from './suspended.tsx';
import { TopBar } from './top-bar.tsx';
import { ViewAsLine } from './view-as-line.tsx';
import { useFrameWords } from './words.ts';

export interface FrameProps {
  /** Null at an address that no screen has. */
  screen: ScreenInfo | null;
  children: ReactNode;
}

/** The frame of either app. `generate` puts it into the app that it writes. */
export function Frame({ screen, children }: FrameProps) {
  const { app } = useEngine();
  const session = useSession();
  // The pieces of the frame are kept apart from those of the page: an agent looks at the page, and marks it.
  const [chrome] = useState(createAnchorRegistry);
  const [page] = useState(createPageFrame);
  const [inset, setInset] = useState(0);
  const isIn = session.state === 'signed_in';
  const suspension = useSuspension();
  // What a person does before and at a sign-in belongs to no organization.
  const held = screen?.role === 'anyone' ? null : suspension;
  const isHeld = held?.isWhole === true;
  const isOnboardingStep = isIn && !isHeld && screen?.step != null;
  const isBare = (screen?.frame === 'bare' && !isOnboardingStep) || !isIn || isHeld;
  const companionEnabled =
    app.server === 'main' &&
    isIn &&
    !isHeld &&
    screen?.role !== 'anyone' &&
    screen?.name !== 'BrowserSession' &&
    (!isBare || isOnboardingStep);
  const Inside = isBare ? BareFrame : app.server === 'admin' ? AdminFrame : MainFrame;
  return (
    <PageFrameProvider value={page}>
      <AgentProvider screen={isIn && !isHeld ? screen : null}>
        <OverlayInset top={inset}>
          <CallProvider chrome={chrome}>
            <PaletteProvider screen={screen} isOn={!isBare} chrome={chrome}>
              <CompanionProvider enabled={companionEnabled}>
                <Inside screen={isHeld ? null : screen} chrome={chrome} onInset={setInset}>
                  {held === null ? null : held.isWhole ? (
                    <Suspended suspension={held} />
                  ) : (
                    <SuspendedNote suspension={held} />
                  )}
                  {isHeld ? null : children}
                </Inside>
              </CompanionProvider>
            </PaletteProvider>
          </CallProvider>
        </OverlayInset>
      </AgentProvider>
    </PageFrameProvider>
  );
}

type Registry = ReturnType<typeof createAnchorRegistry>;
interface InsideProps extends FrameProps {
  chrome: Registry;
  onInset: (height: number) => void;
}

function MainFrame(props: InsideProps) {
  return <Signed {...props} counts={useMainCounts()} />;
}
function AdminFrame(props: InsideProps) {
  return <Signed {...props} counts={useAdminCounts()} />;
}

function Signed({ screen, chrome, onInset, counts, children }: InsideProps & { counts: MenuCounts }) {
  const { app } = useEngine();
  const { colors, width } = useTheme();
  const { width: windowPoints } = useWindowDimensions();
  const companionDocked = useCompanionDockedOpen();
  const desktopPoints = width === 'wide' && windowPoints < 1200 ? 1440 : windowPoints;
  const narrowSideMenu = width === 'medium' || (companionDocked && desktopPoints < 1440);
  const mainAreaPoints = desktopPoints - (narrowSideMenu ? 64 : 220) - (companionDocked ? 380 : 0);
  const mainColumnWidth: Width =
    width === 'wide' && companionDocked && mainAreaPoints < 1200 ? 'medium' : width;
  const { raw, pattern, address } = usePlace();
  const { mode } = usePreferences();
  const { t } = useFrameWords();
  const pageRegistry = useAnchorRegistry();
  const agentPage = useAgentPage();
  const products = useProducts();
  const key = productKeyOf(screen, raw);
  const list = products.state === 'ready' ? products.data.items : null;
  const named = useNamedProduct(key);
  const product = named?.product ?? null;
  const main = useRef<HostInstance>(null);
  const isTabbed = named !== null && screen !== null && screen.tab !== null && screen.shell === 'desktop';
  const isStep = screen?.step != null;
  const { stepNotes } = usePageBare() ?? {};
  const path = address.split('?')[0] ?? address;

  const companion = (
    <CompanionSurface
      screen={screen}
      product={product}
      pageRegistry={pageRegistry}
      viewId={agentPage?.viewId() ?? null}
    />
  );

  const over = (
    <>
      {isTabbed && named !== null && screen !== null ? (
        <ProductHead key={named.product.id} {...named} screen={screen} />
      ) : null}
      <RelatedTabs screens={relatedOf(app, mode, screen)} current={screen} />
    </>
  );
  const bar = <LinkedBar screen={screen} product={product?.name ?? null} onHeight={onInset} />;

  if (width === 'phone')
    return (
      <Chrome registry={chrome}>
        <View style={{ flex: 1, minHeight: 0 }}>
          <PhoneShell screen={screen} pattern={pattern} counts={counts} product={product} bar={bar}>
            <OfPage>
              {screen?.shell === 'phone' ? null : over}
              {children}
            </OfPage>
          </PhoneShell>
          {companion}
        </View>
      </Chrome>
    );
  return (
    <Chrome registry={chrome}>
      <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.paper }}>
        {bar}
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
          <SkipLink to={main} label={t('shell.nav.skip')} />
          <SideMenu
            screen={screen}
            products={list ?? []}
            product={key}
            counts={counts}
            narrow={narrowSideMenu}
          />
          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <ThemeProvider width={mainColumnWidth}>
              <TopBar screen={screen} product={product} />
              <Graticule inset={mainColumnWidth === 'wide' ? 24 : 16} />
              {app.server === 'main' ? (
                <PauseLine product={product} />
              ) : (
                <>
                  <ViewAsLine />
                  <KillLine />
                </>
              )}
              <View ref={main} role="main" tabIndex={-1} style={{ flex: 1, minHeight: 0, outlineWidth: 0 }}>
                <InsideMainContext value={true}>
                  <OfPage>
                    {isStep && screen !== null ? (
                      <View
                        style={{
                          borderBottomWidth: 1,
                          borderColor: colors.line,
                          backgroundColor: colors.chart,
                        }}
                      >
                        <StepLadder screen={screen} product={product} notes={stepNotes} />
                      </View>
                    ) : null}
                    <ScrolledPage page={path}>
                      {over}
                      <View style={{ flexGrow: 1, gap: 16, padding: mainColumnWidth === 'wide' ? 24 : 16 }}>
                        {children}
                      </View>
                    </ScrolledPage>
                  </OfPage>
                </InsideMainContext>
              </View>
            </ThemeProvider>
          </View>
          {companion}
        </View>
      </View>
    </Chrome>
  );
}

/** Everything of the frame says itself to the frame's own list. */
const Chrome = ({ registry, children }: { registry: Registry; children: ReactNode }) => {
  const page = useAnchorRegistry();
  return (
    <PageRegistry value={page}>
      <AnchorProvider registry={registry}>{children}</AnchorProvider>
    </PageRegistry>
  );
};

/** Back to the list of the page, for the page inside the frame. */
function OfPage({ children }: { children: ReactNode }) {
  const page = useContext(PageRegistry);
  return page === null ? children : <AnchorProvider registry={page}>{children}</AnchorProvider>;
}
const PageRegistry = createContext<Registry | null>(null);

/** The first thing that Tab reaches: past the menu, to the page. It is seen while it has the focus. */
function SkipLink({ to, label }: { to: RefObject<HostInstance | null>; label: string }) {
  const { colors } = useTheme();
  const [isSeen, setSeen] = useState(false);
  return (
    <Pressable
      role="button"
      onPress={() => to.current?.focus()}
      onFocus={() => setSeen(true)}
      onBlur={() => setSeen(false)}
      style={{
        position: 'absolute',
        top: isSeen ? 8 : -80,
        start: 8,
        zIndex: 5,
        padding: 12,
        borderRadius: 6,
        backgroundColor: colors.ink,
      }}
    >
      <Text tone="onInk">{label}</Text>
    </Pressable>
  );
}

/** The mark only. Setting a product up has its five steps under it. */
function BareFrame({ screen, chrome, onInset, children }: InsideProps) {
  const { colors } = useTheme();
  const insets = useInsets();
  const { t } = useFrameWords();
  const { raw, address } = usePlace();
  const pageRegistry = useAnchorRegistry();
  const agentPage = useAgentPage();
  const isStep = screen?.step != null;
  const products = useProducts();
  const key = typeof raw.product === 'string' ? raw.product : null;
  const product = products.data?.items.find((one) => one.key === key) ?? null;
  const { flush = false, end, stepNotes } = usePageBare() ?? {};
  return (
    <Chrome registry={chrome}>
      <View style={{ flex: 1, minHeight: 0, backgroundColor: colors.paper }}>
        <LinkedBar screen={screen} product={product?.name ?? null} onHeight={onInset} />
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <View
              role="banner"
              style={{
                paddingHorizontal: 24,
                paddingTop: 12 + insets.top,
                paddingBottom: 12,
                backgroundColor: colors.chart,
                gap: 8,
              }}
            >
              <Row gap={8}>
                <Logo />
                <Text weight={600}>{t('shell.name')}</Text>
                <Grow />
                {end === undefined ? null : <Eyebrow>{end}</Eyebrow>}
                {isStep ? <CompanionButton /> : null}
              </Row>
            </View>
            {isStep && screen !== null ? (
              <StepLadder screen={screen} product={product} notes={stepNotes} />
            ) : null}
            <View role="main" style={{ flex: 1, minHeight: 0, paddingBottom: insets.bottom }}>
              <InsideMainContext value={true}>
                <OfPage>
                  <ScrolledPage page={address.split('?')[0] ?? address}>
                    <View style={{ flexGrow: 1, ...(flush ? {} : { gap: 16, padding: 24 }) }}>
                      {children}
                    </View>
                  </ScrolledPage>
                </OfPage>
              </InsideMainContext>
            </View>
          </View>
          {isStep ? (
            <CompanionSurface
              screen={screen}
              product={product}
              pageRegistry={pageRegistry}
              viewId={agentPage?.viewId() ?? null}
            />
          ) : null}
        </View>
      </View>
    </Chrome>
  );
}
