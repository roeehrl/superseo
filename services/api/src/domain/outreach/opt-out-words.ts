/**
 * What the page behind the opt-out link says, in the recipient's language where it is known (14 section 7).
 * English is what everybody else reads.
 */
export interface OptOutWords {
  readonly done: string;
  /** What it means, for this address. */
  readonly means: (address: string) => string;
  readonly mistake: string;
  readonly undone: string;
  readonly undoneMeans: (address: string) => string;
  readonly over: string;
  readonly unknown: string;
}

export const english: OptOutWords = {
  done: 'You will get no more of these emails',
  means: (address) => `${address} was taken off, and nothing else has to be done.`,
  mistake: 'This was a mistake',
  undone: 'You can be written to again',
  undoneMeans: (address) => `${address} is no longer on the list. You can close this page.`,
  over: 'This can no longer be changed here. Reply to the email, and the person who sent it will read it.',
  unknown:
    'This link is not complete. Copy the whole link from the email, or reply to it with one word: stop.',
};

const others: Readonly<Record<string, OptOutWords>> = {
  de: {
    done: 'Sie bekommen keine weiteren E-Mails dieser Art',
    means: (address) => `${address} wurde ausgetragen. Sie müssen nichts weiter tun.`,
    mistake: 'Das war ein Versehen',
    undone: 'Ihnen darf wieder geschrieben werden',
    undoneMeans: (address) => `${address} steht nicht mehr auf der Liste. Sie können diese Seite schließen.`,
    over: 'Hier lässt sich das nicht mehr ändern. Antworten Sie auf die E-Mail, dann liest es der Absender.',
    unknown:
      'Dieser Link ist unvollständig. Kopieren Sie den ganzen Link aus der E-Mail, oder antworten Sie mit: Stopp.',
  },
  es: {
    done: 'No recibirá más correos como este',
    means: (address) => `Hemos dado de baja ${address}. No tiene que hacer nada más.`,
    mistake: 'Ha sido un error',
    undone: 'Se le puede volver a escribir',
    undoneMeans: (address) => `${address} ya no está en la lista. Puede cerrar esta página.`,
    over: 'Ya no se puede cambiar aquí. Responda al correo y lo leerá la persona que lo envió.',
    unknown:
      'El enlace no está completo. Copie el enlace entero del correo, o responda con una palabra: baja.',
  },
  fr: {
    done: 'Vous ne recevrez plus ces e-mails',
    means: (address) => `${address} a été retirée de la liste. Vous n’avez rien d’autre à faire.`,
    mistake: 'C’était une erreur',
    undone: 'On peut de nouveau vous écrire',
    undoneMeans: (address) => `${address} n’est plus bloquée. Vous pouvez fermer cette page.`,
    over: 'Ce choix ne peut plus être modifié ici. Répondez à l’e-mail : la personne qui l’a envoyé vous lira.',
    unknown: 'Ce lien est incomplet. Copiez le lien entier de l’e-mail, ou répondez par un mot : stop.',
  },
  it: {
    done: 'Non riceverà altre email di questo tipo',
    means: (address) => `${address} è stato rimosso. Non deve fare altro.`,
    mistake: 'È stato un errore',
    undone: 'Le si può scrivere di nuovo',
    undoneMeans: (address) => `${address} non è più nella lista. Può chiudere questa pagina.`,
    over: 'Qui non si può più modificare. Risponda all’email e la leggerà chi l’ha inviata.',
    unknown: 'Il link non è completo. Copi il link intero dall’email, oppure risponda con una parola: stop.',
  },
  nl: {
    done: 'U krijgt geen e-mails van dit soort meer',
    means: (address) => `${address} is afgemeld. U hoeft verder niets te doen.`,
    mistake: 'Dit was een vergissing',
    undone: 'U mag weer worden aangeschreven',
    undoneMeans: (address) => `${address} staat niet meer op de lijst. U kunt deze pagina sluiten.`,
    over: 'Dit kan hier niet meer worden gewijzigd. Beantwoord de e-mail, dan leest de afzender het.',
    unknown:
      'Deze link is niet volledig. Kopieer de hele link uit de e-mail, of antwoord met één woord: stop.',
  },
  pt: {
    done: 'Não vai receber mais e-mails destes',
    means: (address) => `${address} foi retirado da lista. Não precisa de fazer mais nada.`,
    mistake: 'Foi um engano',
    undone: 'Já lhe podem voltar a escrever',
    undoneMeans: (address) => `${address} já não está bloqueado. Pode fechar esta página.`,
    over: 'Já não é possível alterar isto aqui. Responda ao e-mail e será lido por quem o enviou.',
    unknown: 'O link não está completo. Copie o link inteiro do e-mail, ou responda com uma palavra: parar.',
  },
};

/** `pt-BR` reads what there is in `pt`. */
export function optOutWords(tag: string | null): { readonly lang: string; readonly words: OptOutWords } {
  const lang = tag?.split('-')[0]?.toLowerCase() ?? 'en';
  const words = others[lang];
  return words === undefined ? { lang: 'en', words: english } : { lang, words };
}
