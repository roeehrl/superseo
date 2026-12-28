/**
 * What the page behind the opt-out link says, in the recipient's language where it is known (14 section 7).
 * English is what everybody else reads. No sentence names the address, or tells whether the platform knows it, or
 * promises after a mistake that emails come again: the sender may have a reason of their own to send none.
 */
export interface OptOutWords {
  readonly done: string;
  readonly means: string;
  readonly mistake: string;
  readonly undone: string;
  readonly undoneMeans: string;
  readonly over: string;
  readonly incomplete: string;
  readonly unknown: string;
  readonly busy: string;
  readonly busyMeans: string;
}

export const english: OptOutWords = {
  done: 'You will get no more of these emails',
  means:
    'This holds for the address that the email came to. Nothing else has to be done. If another one comes, reply to it with one word: stop.',
  mistake: 'This was a mistake',
  undone: 'The opt-out was taken back',
  undoneMeans: 'The link no longer stops emails to the address that it came to. You can close this page.',
  over: 'This can no longer be changed here. Reply to the email, and the person who sent it will read it.',
  incomplete: 'This link is not complete',
  unknown:
    'This link is not complete. Copy the whole link from the email, or reply to it with one word: stop.',
  busy: 'Too many links were opened at once',
  busyMeans: 'Nothing was changed. Open the link again in a minute.',
};

const others: Readonly<Record<string, OptOutWords>> = {
  de: {
    done: 'Sie bekommen keine weiteren E-Mails dieser Art',
    means:
      'Das gilt für die Adresse, an die die E-Mail ging. Sie müssen nichts weiter tun. Kommt doch noch eine, antworten Sie mit einem Wort: Stopp.',
    mistake: 'Das war ein Versehen',
    undone: 'Die Abmeldung ist zurückgenommen',
    undoneMeans:
      'Der Link hält keine E-Mails mehr auf, die an diese Adresse gehen. Sie können diese Seite schließen.',
    over: 'Hier lässt sich das nicht mehr ändern. Antworten Sie auf die E-Mail, dann liest es der Absender.',
    incomplete: 'Dieser Link ist unvollständig',
    unknown:
      'Dieser Link ist unvollständig. Kopieren Sie den ganzen Link aus der E-Mail, oder antworten Sie mit: Stopp.',
    busy: 'Es wurden zu viele Links auf einmal geöffnet',
    busyMeans: 'Es wurde nichts geändert. Öffnen Sie den Link in einer Minute noch einmal.',
  },
  es: {
    done: 'No recibirá más correos como este',
    means:
      'Vale para la dirección a la que llegó el correo. No tiene que hacer nada más. Si llega otro, responda con una palabra: baja.',
    mistake: 'Ha sido un error',
    undone: 'La baja se ha anulado',
    undoneMeans:
      'El enlace ya no detiene los correos a la dirección a la que llegó. Puede cerrar esta página.',
    over: 'Ya no se puede cambiar aquí. Responda al correo y lo leerá la persona que lo envió.',
    incomplete: 'El enlace no está completo',
    unknown:
      'El enlace no está completo. Copie el enlace entero del correo, o responda con una palabra: baja.',
    busy: 'Se han abierto demasiados enlaces a la vez',
    busyMeans: 'No se ha cambiado nada. Vuelva a abrir el enlace dentro de un minuto.',
  },
  fr: {
    done: 'Vous ne recevrez plus ces e-mails',
    means:
      'Cela vaut pour l’adresse qui a reçu l’e-mail. Vous n’avez rien d’autre à faire. S’il en arrive un autre, répondez par un mot : stop.',
    mistake: 'C’était une erreur',
    undone: 'La désinscription est annulée',
    undoneMeans:
      'Le lien n’arrête plus les e-mails envoyés à l’adresse qui l’a reçu. Vous pouvez fermer cette page.',
    over: 'Ce choix ne peut plus être modifié ici. Répondez à l’e-mail : la personne qui l’a envoyé vous lira.',
    incomplete: 'Ce lien est incomplet',
    unknown: 'Ce lien est incomplet. Copiez le lien entier de l’e-mail, ou répondez par un mot : stop.',
    busy: 'Trop de liens ont été ouverts à la fois',
    busyMeans: 'Rien n’a été modifié. Rouvrez le lien dans une minute.',
  },
  it: {
    done: 'Non riceverà altre email di questo tipo',
    means:
      'Vale per l’indirizzo a cui è arrivata l’email. Non deve fare altro. Se ne arriva un’altra, risponda con una parola: stop.',
    mistake: 'È stato un errore',
    undone: 'La cancellazione è stata annullata',
    undoneMeans:
      'Il link non blocca più le email all’indirizzo a cui è arrivato. Può chiudere questa pagina.',
    over: 'Qui non si può più modificare. Risponda all’email e la leggerà chi l’ha inviata.',
    incomplete: 'Il link non è completo',
    unknown: 'Il link non è completo. Copi il link intero dall’email, oppure risponda con una parola: stop.',
    busy: 'Sono stati aperti troppi link insieme',
    busyMeans: 'Non è cambiato nulla. Riapra il link tra un minuto.',
  },
  nl: {
    done: 'U krijgt geen e-mails van dit soort meer',
    means:
      'Dit geldt voor het adres waarop de e-mail binnenkwam. U hoeft verder niets te doen. Komt er toch nog een, antwoord dan met één woord: stop.',
    mistake: 'Dit was een vergissing',
    undone: 'De afmelding is ingetrokken',
    undoneMeans:
      'De link houdt geen e-mails meer tegen aan het adres waar hij aankwam. U kunt deze pagina sluiten.',
    over: 'Dit kan hier niet meer worden gewijzigd. Beantwoord de e-mail, dan leest de afzender het.',
    incomplete: 'Deze link is niet volledig',
    unknown:
      'Deze link is niet volledig. Kopieer de hele link uit de e-mail, of antwoord met één woord: stop.',
    busy: 'Er zijn te veel links tegelijk geopend',
    busyMeans: 'Er is niets gewijzigd. Open de link over een minuut opnieuw.',
  },
  pt: {
    done: 'Não vai receber mais e-mails destes',
    means:
      'Isto vale para o endereço a que o e-mail chegou. Não precisa de fazer mais nada. Se chegar outro, responda com uma palavra: parar.',
    mistake: 'Foi um engano',
    undone: 'O cancelamento foi anulado',
    undoneMeans: 'O link já não impede os e-mails para o endereço a que chegou. Pode fechar esta página.',
    over: 'Já não é possível alterar isto aqui. Responda ao e-mail e será lido por quem o enviou.',
    incomplete: 'O link não está completo',
    unknown: 'O link não está completo. Copie o link inteiro do e-mail, ou responda com uma palavra: parar.',
    busy: 'Foram abertos demasiados links ao mesmo tempo',
    busyMeans: 'Nada foi alterado. Volte a abrir o link daqui a um minuto.',
  },
};

const inWords = (tag: string): Said | null => {
  const lang = tag.trim().split('-')[0]?.toLowerCase() ?? '';
  const words = lang === 'en' ? english : others[lang];
  return words === undefined ? null : { lang, words };
};

interface Said {
  readonly lang: string;
  readonly words: OptOutWords;
}

/** The languages that a browser asks for, the dearest first. */
const askedFor = (header: string): string[] =>
  header
    .split(',')
    .map((part) => {
      const [tag = '', ...rest] = part.split(';');
      const weight = Number(/^\s*q=([\d.]+)\s*$/.exec(rest[0] ?? 'q=1')?.[1] ?? 0);
      return { tag, weight };
    })
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map(({ tag }) => tag);

/**
 * What the reader's own browser asks for comes first, and is the same for a token that nobody was given. Where it
 * asks for nothing that is here, the language of the lead counts. `pt-BR` reads what there is in `pt`.
 */
export function optOutWords(accepted: string | undefined, ofLead: string | null): Said {
  for (const tag of [...askedFor(accepted ?? ''), ofLead ?? '']) {
    const said = inWords(tag);
    if (said !== null) return said;
  }
  return { lang: 'en', words: english };
}
