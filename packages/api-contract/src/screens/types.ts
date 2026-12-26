/** The form of the generated screen lists. Chapter 01 section 11: what `gui.manifest` answers. */
import type { AdminRole, MainRole } from '../manifest/access.ts';

export interface ScreenManifestParam {
  name: string;
  /** A part of the address, or of its query. */
  in: 'path' | 'query';
  /** `window` is one of the listed windows, or two dates (chapter 18a section 4). */
  type: 'id' | 'key' | 'text' | 'enum' | 'boolean' | 'date' | 'number' | 'window';
  values?: readonly string[];
  /** What a missing or a wrong value opens. */
  default?: string;
  /** Two dates may stand in place of a listed window. */
  two_dates?: boolean;
  required?: boolean;
}

export interface ScreenManifestEntry<Role extends string = string> {
  /** The name an agent gives to `superseo_gui_show`. */
  name: string;
  sentence: string;
  /** An Expo Router pattern. */
  address: string;
  /** Further addresses that open the same screen, such as a list with one record open. */
  other_addresses: readonly string[];
  /** The way to it from the menu, from the outside in. Empty for a screen outside the menu. */
  menu_path: readonly string[];
  params: readonly ScreenManifestParam[];
  /** The lowest role that may open it. */
  role: Role;
  shell: 'desktop' | 'phone';
  /** The way to it shows in Power mode only. Mode never refuses an address. */
  power_mode: boolean;
  /** Whether an agent may show it. The phone app takes no part (D36). */
  can_be_shown: boolean;
  /** The test ids a mark may anchor to. A part in angle brackets is filled with the record's own. */
  marks: readonly string[];
  /** What the agent bar adds after "is showing you". */
  agent_bar: string | null;
  /** The operations it reads and calls. */
  operations: readonly string[];
}

export interface ScreenManifest<Role extends string = string> {
  /** SHA-256 of the screens as JSON. A client that has this hash has this list. */
  hash: string;
  screens: readonly ScreenManifestEntry<Role>[];
  /** What the frame around every screen calls: the top bar, the agent bar and the command box. */
  shell_operations: readonly string[];
  /** Pages with an address that no agent can show, mark or read: sign-in and the approval of a login. */
  pages_outside: readonly string[];
  /** States of every screen, with no address: the command box, the agent bar and "show the call". */
  states: readonly string[];
}

/** `anyone` is a person who is not signed in. `signed_in` is any person, whatever the organization. */
export type MainScreenRole = MainRole | 'signed_in' | 'anyone';
export type AdminScreenRole = AdminRole;
