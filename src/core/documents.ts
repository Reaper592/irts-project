import type { BusinessDoc, Client, Company, EventBooking, LandingPage, Product, Project, Staff } from './types';
import { bookingCost, bookingRevenue, daysBetween, docTotals, lineTotals } from './calc';
import { esc, formatDate, money, num, rentalDays, today } from './utils';

const KIND_TITLE: Record<BusinessDoc['kind'], string> = {
  devis: 'DEVIS',
  facture: 'FACTURE',
  avoir: 'AVOIR',
};

/**
 * Document imprimable (A4) pret pour l'impression PDF du navigateur.
 * Les mentions legales francaises obligatoires sont incluses : identite,
 * TVA, delais de paiement, penalites de retard et indemnite de recouvrement.
 */
export function renderDocumentHTML(
  doc: BusinessDoc,
  company: Company,
  client: Client | undefined,
  products: Product[],
  /** Les autres documents, pour retrouver celui dont celui-ci decoule. */
  docs: BusinessDoc[] = [],
): string {
  const totals = docTotals(doc, products);
  const byId = new Map(products.map((product) => [product.id, product]));
  const isQuote = doc.kind === 'devis';
  const source = doc.sourceDocId ? docs.find((entry) => entry.id === doc.sourceDocId) ?? null : null;
  const days = doc.eventStart && doc.eventEnd ? rentalDays(doc.eventStart, doc.eventEnd) : 0;

  const rows = doc.lines
    .map((line) => {
      const product = line.productId ? byId.get(line.productId) ?? null : null;
      const computed = lineTotals(line, product);
      return `<tr>
        <td>
          <strong>${esc(line.designation)}</strong>
          ${line.description ? `<div class="desc">${esc(line.description)}</div>` : ''}
        </td>
        <td class="n">${num(line.qty, line.qty % 1 ? 2 : 0)}</td>
        <td class="n">${line.kind === 'location' ? `${num(line.days)} j${line.degressive && computed.billedDays !== line.days ? `<div class="desc">facturé ${num(computed.billedDays, 2)} j</div>` : ''}` : '—'}</td>
        <td class="n">${money(line.unitPrice)}</td>
        <td class="n">${line.discountPct ? `${num(line.discountPct, 1)} %` : '—'}</td>
        <td class="n">${num(line.vatRate, 1)} %</td>
        <td class="n"><strong>${money(computed.netHT)}</strong></td>
      </tr>`;
    })
    .join('');

  const vatRows = totals.vatByRate
    .map(
      (bucket) =>
        `<tr><td>TVA ${num(bucket.rate, 1)} % sur ${money(bucket.base)}</td><td class="n">${money(bucket.vat)}</td></tr>`,
    )
    .join('');

  const payments = doc.payments.length
    ? `<div class="block">
        <h3>Règlements enregistrés</h3>
        <table class="mini">
          ${doc.payments
            .map(
              (payment) =>
                `<tr><td>${formatDate(payment.date)} — ${esc(payment.method)}${payment.reference ? ` (${esc(payment.reference)})` : ''}</td><td class="n">${money(payment.amount)}</td></tr>`,
            )
            .join('')}
          <tr class="tot"><td>Reste à régler</td><td class="n">${money(totals.balance)}</td></tr>
        </table>
      </div>`
    : '';

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<title>${esc(doc.number)} — ${esc(company.name)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; color: #16181d; font-size: 10.5px; margin: 0; line-height: 1.45; }
  .sheet { max-width: 190mm; margin: 0 auto; }
  header { display: flex; gap: 20px; align-items: flex-start; border-bottom: 3px solid ${company.accent}; padding-bottom: 12px; }
  .logo { width: 46px; height: 46px; border-radius: 10px; background: ${company.accent}; color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px; letter-spacing: 0.5px; }
  .ident h1 { font-size: 15px; margin: 0 0 2px; }
  .ident p { margin: 0; color: #55595f; font-size: 9.5px; }
  .docmeta { margin-left: auto; text-align: right; }
  .docmeta .kind { font-size: 20px; font-weight: 700; letter-spacing: 1.5px; color: ${company.accent}; }
  .docmeta .no { font-size: 12px; font-weight: 600; }
  .docmeta p { margin: 1px 0; color: #55595f; font-size: 9.5px; }
  .parties { display: flex; gap: 16px; margin: 16px 0 6px; }
  .party { flex: 1; border: 1px solid #dfe2e6; border-radius: 8px; padding: 10px 12px; }
  .party h3 { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.09em; color: #7b8089; margin: 0 0 5px; }
  .party strong { font-size: 11.5px; }
  .party p { margin: 1px 0; color: #45484e; }
  .context { background: #f4f6f8; border-radius: 8px; padding: 9px 12px; margin: 10px 0; display: flex; gap: 22px; flex-wrap: wrap; }
  .context div span { display: block; font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.07em; color: #7b8089; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 10px; }
  table.lines th { text-align: left; font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #7b8089; border-bottom: 1.5px solid #16181d; padding: 6px 5px; }
  table.lines td { padding: 6px 5px; border-bottom: 1px solid #e6e8eb; vertical-align: top; }
  table.lines .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .desc { color: #7b8089; font-size: 9px; margin-top: 1px; }
  .foot { display: flex; gap: 18px; margin-top: 14px; align-items: flex-start; }
  .foot .left { flex: 1; }
  .totals { width: 74mm; }
  .totals table { width: 100%; border-collapse: collapse; }
  .totals td { padding: 4px 6px; }
  .totals .n { text-align: right; font-variant-numeric: tabular-nums; }
  .totals .grand td { border-top: 2px solid #16181d; font-size: 13px; font-weight: 700; padding-top: 7px; }
  .totals .due td { background: ${company.accent}14; font-weight: 600; }
  .block { margin-top: 12px; }
  .block h3 { font-size: 9px; text-transform: uppercase; letter-spacing: 0.08em; color: #7b8089; margin: 0 0 4px; }
  table.mini { width: 100%; border-collapse: collapse; }
  table.mini td { padding: 3px 0; border-bottom: 1px solid #eceef0; }
  table.mini .n { text-align: right; font-variant-numeric: tabular-nums; }
  table.mini .tot td { font-weight: 700; border-bottom: 0; }
  .terms { margin-top: 14px; font-size: 8.8px; color: #55595f; border-top: 1px solid #e6e8eb; padding-top: 8px; }
  .sign { margin-top: 14px; border: 1px dashed #b9bec5; border-radius: 8px; padding: 10px 12px; font-size: 9.5px; }
  .sign .box { height: 42px; }
  .legal { margin-top: 12px; font-size: 8px; color: #7b8089; text-align: center; border-top: 1px solid #e6e8eb; padding-top: 6px; }
  @media print { .noprint { display: none; } }
  .noprint { position: fixed; top: 10px; right: 10px; }
  .noprint button { font: inherit; font-size: 12px; padding: 8px 14px; border-radius: 8px; border: 0; background: ${company.accent}; color: #fff; cursor: pointer; }
</style></head>
<body>
<div class="noprint"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button></div>
<div class="sheet">
  <header>
    <div class="logo">${esc(company.mark)}</div>
    <div class="ident">
      <h1>${esc(company.legalName)}</h1>
      <p>${esc(company.tagline)}</p>
      <p>${esc(company.address)} — ${esc(company.zip)} ${esc(company.city)}</p>
      <p>${esc(company.phone)} · ${esc(company.email)} · ${esc(company.website)}</p>
    </div>
    <div class="docmeta">
      <div class="kind">${KIND_TITLE[doc.kind]}</div>
      <div class="no">${esc(doc.number)}</div>
      <p>Date : ${formatDate(doc.date)}</p>
      <p>${isQuote ? 'Valable jusqu’au' : 'Échéance'} : ${formatDate(doc.dueDate)}</p>
    </div>
  </header>

  <div class="parties">
    <div class="party">
      <h3>Émetteur</h3>
      <strong>${esc(company.legalName)}</strong>
      <p>SAS au capital de ${money(company.capital)}</p>
      <p>SIRET ${esc(company.siret)} · APE ${esc(company.ape)}</p>
      <p>TVA intracommunautaire ${esc(company.vatNumber)}</p>
      <p>${esc(company.rcs)}</p>
    </div>
    <div class="party">
      <h3>Client</h3>
      <strong>${esc(client?.name ?? '—')}</strong>
      <p>${esc(client?.address ?? '')}</p>
      <p>${esc(client?.zip ?? '')} ${esc(client?.city ?? '')}</p>
      ${client?.siret ? `<p>SIRET ${esc(client.siret)}</p>` : ''}
      ${client?.vatNumber ? `<p>TVA ${esc(client.vatNumber)}</p>` : ''}
      ${client?.contacts?.[0] ? `<p>Contact : ${esc(client.contacts[0].name)} — ${esc(client.contacts[0].email)}</p>` : ''}
    </div>
  </div>

  ${
    doc.title || doc.venue || doc.eventStart || source
      ? `<div class="context">
          ${doc.title ? `<div><span>Objet</span>${esc(doc.title)}</div>` : ''}
          ${
            /* Un avoir doit porter la reference de la facture qu'il rectifie ;
               une facture issue d'un devis gagne a rappeler son origine. */
            source
              ? `<div><span>${doc.kind === 'avoir' ? 'Rectifie la facture' : 'Référence'}</span>${esc(source.number)} du ${formatDate(source.date)}</div>`
              : ''
          }
          ${doc.venue ? `<div><span>Lieu</span>${esc(doc.venue)}</div>` : ''}
          ${
            /* La date de la vente ou de la prestation est une mention
               obligatoire de la facture (art. L441-9 du code de commerce) :
               elle s'imprime des qu'elle est connue, location ou non. */
            doc.eventStart
              ? `<div><span>${isQuote ? 'Période' : 'Date de la prestation'}</span>${formatDate(doc.eventStart)}${
                  doc.eventEnd && doc.eventEnd !== doc.eventStart
                    ? ` → ${formatDate(doc.eventEnd)}${days ? ` (${days} j)` : ''}`
                    : ''
                }</div>`
              : ''
          }
        </div>`
      : ''
  }

  <table class="lines">
    <thead><tr>
      <th>Désignation</th><th class="n">Qté</th><th class="n">Durée</th>
      <th class="n">P.U. HT</th><th class="n">Remise</th><th class="n">TVA</th><th class="n">Total HT</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="foot">
    <div class="left">
      ${doc.notes ? `<div class="block"><h3>Notes</h3><div>${esc(doc.notes).replace(/\n/g, '<br>')}</div></div>` : ''}
      ${payments}
      <div class="block">
        <h3>Règlement</h3>
        <div>Par virement — ${esc(company.bank)}<br>IBAN ${esc(company.iban)} · BIC ${esc(company.bic)}</div>
      </div>
    </div>
    <div class="totals">
      <table>
        <tr><td>Total brut HT</td><td class="n">${money(totals.grossHT)}</td></tr>
        ${totals.lineDiscounts ? `<tr><td>Remises lignes</td><td class="n">− ${money(totals.lineDiscounts)}</td></tr>` : ''}
        ${totals.globalDiscount ? `<tr><td>Remise globale ${num(doc.globalDiscountPct, 1)} %</td><td class="n">− ${money(totals.globalDiscount)}</td></tr>` : ''}
        ${totals.shipping ? `<tr><td>Livraison / transport</td><td class="n">${money(totals.shipping)}</td></tr>` : ''}
        <tr><td><strong>Total net HT</strong></td><td class="n"><strong>${money(totals.netHT)}</strong></td></tr>
        ${vatRows}
        <tr class="grand"><td>Total TTC</td><td class="n">${money(totals.totalTTC)}</td></tr>
        ${doc.depositPct ? `<tr class="due"><td>Acompte ${num(doc.depositPct, 0)} % à la commande</td><td class="n">${money(totals.deposit)}</td></tr>` : ''}
        ${!isQuote && totals.paid ? `<tr class="due"><td>Reste dû</td><td class="n">${money(totals.balance)}</td></tr>` : ''}
      </table>
    </div>
  </div>

  ${
    isQuote
      ? `<div class="sign">
          <strong>Bon pour accord</strong> — date, signature et cachet, précédés de la mention « Lu et approuvé »
          ${doc.signedAt ? `<p style="color:#1c7c1c;margin-top:6px">Signé électroniquement le ${formatDate(doc.signedAt)} par ${esc(doc.signedBy)}</p>` : '<div class="box"></div>'}
        </div>`
      : ''
  }

  <div class="terms"><strong>Conditions.</strong> ${esc(doc.terms || company.cgv)}</div>

  <div class="legal">
    ${esc(company.legalName)} — SAS au capital de ${money(company.capital)} — ${esc(company.rcs)} — TVA ${esc(company.vatNumber)} — Assurance : ${esc(company.insurance)}.<br>
    Paiement à ${num(company.paymentTermsDays)} jours. Pénalités de retard : ${num(company.lateFeeRate * 100, 2)} % l’an.
    Indemnité forfaitaire pour frais de recouvrement : ${money(company.recoveryFee)} (art. L441-10 et D441-5 du code de commerce). Escompte pour paiement anticipé : néant.
  </div>
</div>
</body></html>`;
}

/**
 * Contrat d'engagement d'un intervenant sur un evenement.
 *
 * Un seul modele pour tous les corps de metier : le DJ, l'agent de securite et
 * le secouriste signent le meme document, seules changent la mission et la
 * remuneration. Les mentions suivent ce qu'exige un contrat de prestation —
 * parties identifiees, objet, lieu, dates et horaires, remuneration et
 * modalites de reglement, obligations de chacun, assurance, annulation — avec
 * les deux blocs de signature.
 */
export function renderContractHTML(
  booking: EventBooking,
  project: Project,
  company: Company,
  client: Client | undefined,
  staff: Staff[],
): string {
  const member = booking.staffId ? staff.find((entry) => entry.id === booking.staffId) : undefined;
  const nom = booking.name || member?.name || '—';
  const jours = daysBetween(booking.start, booking.end);
  const personnes = Math.max(1, booking.headcount);
  const montant = bookingRevenue(booking, staff) || bookingCost(booking, staff);
  const unitaire = personnes * jours > 0 ? montant / (personnes * jours) : montant;

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<title>Contrat ${esc(booking.contractNumber || nom)}</title>
<style>
 @page { size: A4; margin: 16mm 15mm; }
 body { font-family: "Helvetica Neue", Arial, sans-serif; color:#16181d; margin:0; font-size:12px; line-height:1.55; }
 .sheet { max-width: 185mm; margin: 0 auto; }
 header { display:flex; align-items:flex-start; gap:14px; border-bottom:3px solid ${company.accent}; padding-bottom:10px; margin-bottom:16px; }
 .logo { width:42px; height:42px; border-radius:9px; background:${company.accent}; color:#fff; display:grid; place-items:center; font-weight:700; }
 h1 { font-size:17px; margin:0 0 2px; }
 .sub { color:#6b7078; font-size:11px; }
 .no { text-align:right; margin-left:auto; font-size:11px; color:#6b7078; }
 .no strong { display:block; font-size:14px; color:#16181d; }
 h2 { font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:#7b8089; margin:16px 0 5px; }
 .parties { display:flex; gap:12px; }
 .party { flex:1; border:1px solid #e3e6ea; border-radius:9px; padding:10px 12px; }
 .party strong { display:block; margin-bottom:3px; }
 .party p { margin:1px 0; color:#4a4f57; font-size:11px; }
 table.rec { border-collapse:collapse; width:100%; margin-top:4px; }
 table.rec th, table.rec td { border-bottom:1px solid #e6e8eb; padding:5px 6px; text-align:left; font-size:11.5px; }
 table.rec th { font-size:9px; text-transform:uppercase; letter-spacing:.06em; color:#7b8089; }
 table.rec td.n { text-align:right; font-variant-numeric: tabular-nums; }
 tr.total td { border-top:1.5px solid #16181d; border-bottom:0; font-weight:700; padding-top:7px; }
 ol { padding-left:18px; margin:4px 0; }
 ol li { margin-bottom:5px; }
 .sign { display:flex; gap:12px; margin-top:22px; }
 .sign div { flex:1; border:1px solid #e3e6ea; border-radius:9px; padding:10px 12px; min-height:92px; }
 .sign span { font-size:9px; text-transform:uppercase; letter-spacing:.06em; color:#7b8089; }
 .legal { margin-top:16px; padding-top:9px; border-top:1px solid #e6e8eb; color:#7b8089; font-size:9.5px; }
 .noprint button { position:fixed; top:10px; right:10px; font:inherit; padding:8px 14px; border:0; border-radius:8px; background:${company.accent}; color:#fff; cursor:pointer; }
 @media print { .noprint { display:none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button></div>
<div class="sheet">
 <header>
  <div class="logo">${esc(company.mark)}</div>
  <div><h1>Contrat d’engagement</h1><div class="sub">${esc(project.name)}</div></div>
  <div class="no">${booking.contractNumber ? `<strong>${esc(booking.contractNumber)}</strong>` : ''}Établi le ${formatDate(today())}</div>
 </header>

 <h2>Entre les soussignés</h2>
 <div class="parties">
  <div class="party">
   <strong>${esc(company.legalName)}</strong>
   <p>SAS au capital de ${money(company.capital)}</p>
   <p>${esc(company.address)} — ${esc(company.zip)} ${esc(company.city)}</p>
   <p>SIRET ${esc(company.siret)} · ${esc(company.rcs)}</p>
   <p>TVA ${esc(company.vatNumber)}</p>
   <p style="margin-top:4px">Ci-après « l’organisateur ».</p>
  </div>
  <div class="party">
   <strong>${esc(nom)}</strong>
   ${booking.company ? `<p>${esc(booking.company)}</p>` : ''}
   ${booking.phone ? `<p>${esc(booking.phone)}</p>` : ''}
   ${booking.email ? `<p>${esc(booking.email)}</p>` : ''}
   ${member ? `<p>${esc(member.role)}</p>` : ''}
   <p style="margin-top:4px">Ci-après « l’intervenant ».</p>
  </div>
 </div>

 <h2>Article 1 — Objet de la mission</h2>
 <p>L’intervenant assure la mission de <strong>${esc(booking.label || ROLE_LABEL[booking.role])}</strong>
 dans le cadre de l’événement « ${esc(project.name)} »${client ? `, organisé pour le compte de ${esc(client.name)}` : ''}.</p>

 <h2>Article 2 — Lieu, dates et horaires</h2>
 <table class="rec">
  <tr><th>Lieu</th><td>${esc(project.venue || '—')}${project.address ? ` — ${esc(project.address)}` : ''}</td></tr>
  <tr><th>Période</th><td>${formatDate(booking.start)} → ${formatDate(booking.end)} (${num(jours)} jour${jours > 1 ? 's' : ''})</td></tr>
  <tr><th>Convocation</th><td>${booking.callTime ? `${esc(booking.callTime)} sur site` : 'À confirmer'}</td></tr>
  <tr><th>Effectif engagé</th><td>${num(personnes)} personne${personnes > 1 ? 's' : ''}</td></tr>
 </table>

 <h2>Article 3 — Rémunération</h2>
 <table class="rec">
  <thead><tr><th>Désignation</th><th class="n">Nb</th><th class="n">Jours</th><th class="n">P.U. HT</th><th class="n">Total HT</th></tr></thead>
  <tbody>
   <tr>
    <td>${esc(booking.label || ROLE_LABEL[booking.role])}</td>
    <td class="n">${num(personnes)}</td>
    <td class="n">${num(jours)}</td>
    <td class="n">${money(unitaire)}</td>
    <td class="n">${money(montant)}</td>
   </tr>
   ${booking.expenses ? `<tr><td>Frais forfaitaires (déplacement, repas, hébergement)</td><td class="n">—</td><td class="n">—</td><td class="n">${money(booking.expenses)}</td><td class="n">${money(booking.expenses)}</td></tr>` : ''}
   <tr class="total"><td colspan="4">Total HT</td><td class="n">${money(montant + booking.expenses)}</td></tr>
  </tbody>
 </table>
 <p>Règlement à ${num(company.paymentTermsDays)} jours à compter de la réception de la facture de l’intervenant,
 par virement sur le compte qu’il aura communiqué.</p>

 <h2>Article 4 — Obligations de l’intervenant</h2>
 <ol>
  <li>Se présenter à l’heure de convocation, en tenue adaptée à la mission, et respecter les consignes du régisseur général.</li>
  <li>Disposer des qualifications, agréments et autorisations exigés par la mission${booking.role === 'securite' ? ' — notamment la carte professionnelle CNAPS en cours de validité' : ''}.</li>
  <li>Être à jour de ses obligations sociales et fiscales, et fournir sur demande une attestation de vigilance URSSAF.</li>
  <li>Justifier d’une assurance responsabilité civile professionnelle couvrant la mission.</li>
  <li>Respecter les règles de sécurité du site et les horaires d’exploitation autorisés.</li>
 </ol>

 <h2>Article 5 — Obligations de l’organisateur</h2>
 <ol>
  <li>Mettre à disposition les moyens techniques et les accès nécessaires à la mission.</li>
  <li>Communiquer le planning définitif au plus tard 72 heures avant la date.</li>
  <li>Régler la rémunération convenue dans le délai prévu à l’article 3.</li>
 </ol>

 <h2>Article 6 — Annulation</h2>
 <p>En cas d’annulation par l’organisateur moins de 15 jours avant la date, l’intervenant conserve 50 % de la
 rémunération ; moins de 72 heures avant, la totalité. En cas d’annulation par l’intervenant, celui-ci s’engage
 à proposer un remplaçant de qualification équivalente ou, à défaut, à indemniser l’organisateur des frais engagés.
 Les cas de force majeure sont réservés.</p>

 <h2>Article 7 — Droit applicable</h2>
 <p>Le présent contrat est soumis au droit français. À défaut d’accord amiable, les tribunaux du ressort
 du siège social de l’organisateur sont seuls compétents.</p>

 ${booking.notes ? `<h2>Particularités</h2><p>${esc(booking.notes)}</p>` : ''}

 <div class="sign">
  <div><span>Pour l’organisateur</span><br>${esc(company.legalName)}<br><small>Date, signature et cachet</small></div>
  <div><span>L’intervenant</span><br>${esc(nom)}<br><small>Date et signature, précédées de « Lu et approuvé »</small></div>
 </div>

 <div class="legal">
  ${esc(company.legalName)} — ${esc(company.address)}, ${esc(company.zip)} ${esc(company.city)} —
  SIRET ${esc(company.siret)} — ${esc(company.rcs)} — Assurance : ${esc(company.insurance)}.
  ${booking.signedAt ? `<br>Signé le ${formatDate(booking.signedAt)}.` : ''}
 </div>
</div>
</body></html>`;
}

/** Intitules des corps de metier, partages par le contrat et l'interface. */
export const ROLE_LABEL: Record<EventBooking['role'], string> = {
  regie: 'Régie générale',
  son: 'Son',
  lumiere: 'Lumière',
  video: 'Vidéo',
  structure: 'Structure et levage',
  dj: 'DJ',
  artiste: 'Artiste',
  securite: 'Sécurité',
  accueil: 'Accueil et billetterie',
  secouriste: 'Secourisme',
  bar: 'Bar',
  cuisine: 'Cuisine',
  logistique: 'Logistique',
  nettoyage: 'Nettoyage',
  autre: 'Autre',
};

/** Ouvre le document dans un onglet dedie, pret a etre imprime en PDF. */
export function openPrintable(html: string): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  return true;
}

/* ------------------------------------------------- site de prospection */

const PALETTES = {
  nuit: { bg: '#0c1017', panel: '#141a23', ink: '#eef2f7', ink2: '#9aa7b6', accent: '#3987e5' },
  maree: { bg: '#071614', panel: '#0e211d', ink: '#eaf5f1', ink2: '#94b3a9', accent: '#19a874' },
  ambre: { bg: '#150f1e', panel: '#1e1729', ink: '#f2eefa', ink2: '#a99cc0', accent: '#9085e9' },
  clair: { bg: '#f7f8fa', panel: '#ffffff', ink: '#14171c', ink2: '#5b626d', accent: '#2a78d6' },
} as const;

function sectionHTML(section: LandingPage['sections'][number]): string {
  const pairs = section.items.map((item) => {
    const [head, ...rest] = item.split('|');
    return { head: head.trim(), body: rest.join('|').trim() };
  });

  switch (section.kind) {
    case 'chiffres':
      return `<section><h2>${esc(section.title)}</h2><div class="stats">${pairs
        .map((pair) => `<div class="stat"><strong>${esc(pair.head)}</strong><span>${esc(pair.body)}</span></div>`)
        .join('')}</div></section>`;
    case 'services':
    case 'galerie':
      return `<section><h2>${esc(section.title)}</h2><div class="cards">${pairs
        .map((pair) => `<div class="c"><h3>${esc(pair.head)}</h3><p>${esc(pair.body)}</p></div>`)
        .join('')}</div></section>`;
    case 'temoignages':
      return `<section><h2>${esc(section.title)}</h2><div class="cards">${pairs
        .map((pair) => `<blockquote class="c"><p>${esc(pair.body)}</p><cite>${esc(pair.head)}</cite></blockquote>`)
        .join('')}</div></section>`;
    case 'faq':
      return `<section><h2>${esc(section.title)}</h2><div class="faq">${pairs
        .map((pair) => `<details><summary>${esc(pair.head)}</summary><p>${esc(pair.body)}</p></details>`)
        .join('')}</div></section>`;
    default:
      return `<section><h2>${esc(section.title)}</h2><p class="lead">${esc(section.body).replace(/\n/g, '<br>')}</p></section>`;
  }
}

/**
 * Genere une page de prospection autonome (HTML unique, sans dependance).
 *
 * Le formulaire poste la demande au serveur IRTS, qui la verse au pipeline
 * comme une affaire au stade « nouveau ». `endpoint` vaut par defaut l'adresse
 * du serveur qui sert la page ; pour une page hebergee ailleurs, on passe
 * l'adresse complete du serveur. Si l'envoi echoue, la demande est conservee
 * dans le navigateur du visiteur et la page affiche le telephone : mieux vaut
 * un appel qu'une demande perdue en silence.
 */
export function renderLandingHTML(page: LandingPage, company: Company, endpoint = '/api/prospect'): string {
  const theme = PALETTES[page.palette];
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.heroSubtitle)}">
<meta property="og:title" content="${esc(page.heroTitle)}">
<meta property="og:description" content="${esc(page.heroSubtitle)}">
<style>
  :root { --bg:${theme.bg}; --panel:${theme.panel}; --ink:${theme.ink}; --ink2:${theme.ink2}; --accent:${theme.accent}; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height:1.6; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 0 22px; }
  header.nav { display:flex; align-items:center; gap:12px; padding:18px 0; }
  .logo { width:36px; height:36px; border-radius:10px; background:var(--accent); color:#fff; display:grid; place-items:center; font-weight:700; }
  .nav strong { font-size:15px; }
  .nav .tel { margin-left:auto; font-size:13px; color:var(--ink2); }
  .hero { padding: 56px 0 44px; }
  .hero h1 { font-size: clamp(30px, 5vw, 50px); line-height:1.08; letter-spacing:-0.025em; margin:0 0 16px; max-width: 18ch; }
  .hero p { font-size: 17px; color: var(--ink2); max-width: 60ch; margin: 0 0 26px; }
  .cta { display:inline-flex; align-items:center; gap:8px; background:var(--accent); color:#fff; text-decoration:none; padding: 13px 24px; border-radius: 10px; font-weight:600; font-size:15px; }
  .cta:hover { filter: brightness(1.08); }
  section { padding: 34px 0; border-top: 1px solid color-mix(in oklab, var(--ink) 10%, transparent); }
  h2 { font-size: 22px; letter-spacing:-0.015em; margin: 0 0 18px; }
  .lead { color: var(--ink2); max-width: 68ch; }
  .stats { display:grid; grid-template-columns: repeat(auto-fit, minmax(160px,1fr)); gap: 14px; }
  .stat { background:var(--panel); border-radius:12px; padding:18px; }
  .stat strong { display:block; font-size:26px; letter-spacing:-0.02em; }
  .stat span { color: var(--ink2); font-size: 13px; }
  .cards { display:grid; grid-template-columns: repeat(auto-fit, minmax(230px,1fr)); gap:14px; }
  .c { background:var(--panel); border-radius:12px; padding:18px; }
  .c h3 { margin:0 0 6px; font-size:15px; }
  .c p { margin:0; color:var(--ink2); font-size:13.5px; }
  blockquote.c { margin:0; }
  blockquote cite { display:block; margin-top:10px; font-style:normal; font-size:12.5px; color:var(--accent); }
  details { background:var(--panel); border-radius:10px; padding:12px 16px; margin-bottom:8px; }
  summary { cursor:pointer; font-weight:600; }
  details p { color:var(--ink2); margin:8px 0 0; }
  form { background:var(--panel); border-radius:14px; padding:22px; display:grid; grid-template-columns:1fr 1fr; gap:12px; }
  form .full { grid-column: 1 / -1; }
  label { display:block; font-size:12px; color:var(--ink2); margin-bottom:5px; }
  input, textarea, select { width:100%; padding:10px 12px; border-radius:9px; border:1px solid color-mix(in oklab, var(--ink) 16%, transparent); background:var(--bg); color:var(--ink); font:inherit; font-size:14px; }
  button { background:var(--accent); color:#fff; border:0; padding:13px 22px; border-radius:10px; font:inherit; font-weight:600; font-size:15px; cursor:pointer; }
  .ok { display:none; background: color-mix(in oklab, var(--accent) 18%, transparent); border-radius:10px; padding:14px 16px; margin-top:12px; }
  footer { padding: 26px 0 40px; color:var(--ink2); font-size:12px; border-top:1px solid color-mix(in oklab, var(--ink) 10%, transparent); }
  @media (max-width: 620px) { form { grid-template-columns: 1fr; } }
</style></head>
<body>
<div class="wrap">
  <header class="nav">
    <div class="logo">${esc(company.mark)}</div>
    <strong>${esc(company.name)}</strong>
    <span class="tel">${esc(company.phone)}</span>
  </header>

  <div class="hero">
    <h1>${esc(page.heroTitle)}</h1>
    <p>${esc(page.heroSubtitle)}</p>
    <a class="cta" href="#contact">${esc(page.ctaLabel)} →</a>
  </div>

  ${page.sections.map(sectionHTML).join('')}

  <section id="contact">
    <h2>Parlons de votre projet</h2>
    <p class="lead">Réponse sous 24 h ouvrées, devis détaillé sous 48 h.</p>
    <form id="lead-form">
      <div><label for="f-nom">Nom / société</label><input id="f-nom" name="nom" required></div>
      <div><label for="f-mail">E-mail</label><input id="f-mail" type="email" name="email" required></div>
      <div><label for="f-tel">Téléphone</label><input id="f-tel" name="tel"></div>
      <div><label for="f-date">Date de l’événement</label><input id="f-date" type="date" name="date"></div>
      <div class="full"><label for="f-budget">Budget estimé</label>
        <select id="f-budget" name="budget">
          <option>Moins de 2 000 €</option><option>2 000 – 10 000 €</option>
          <option>10 000 – 30 000 €</option><option>Plus de 30 000 €</option>
        </select></div>
      <div class="full"><label for="f-msg">Votre projet</label><textarea id="f-msg" name="message" rows="4"></textarea></div>
      <div class="full"><button type="submit">${esc(page.ctaLabel)}</button></div>
    </form>
    <div class="ok" id="ok">Merci, votre demande est enregistrée. ${esc(company.name)} vous recontacte sous 24 h ouvrées.</div>
    <div class="ok" id="repli" style="display:none">
      L’envoi n’a pas abouti. Appelez-nous au <strong>${esc(company.phone)}</strong>
      ou écrivez à <strong>${esc(company.email)}</strong> — nous reprenons votre demande immédiatement.
    </div>
  </section>

  <footer>
    ${esc(company.legalName)} — ${esc(company.address)}, ${esc(company.zip)} ${esc(company.city)} —
    ${esc(company.email)} — SIRET ${esc(company.siret)} — TVA ${esc(company.vatNumber)}
  </footer>
</div>
<script>
  var ENDPOINT = ${JSON.stringify(endpoint)};
  function secours(data) {
    // Filet de securite : la demande reste dans le navigateur du visiteur et
    // la page invite a telephoner, plutot que de disparaitre sans trace.
    try {
      var store = JSON.parse(localStorage.getItem('irts.leads') || '[]');
      store.push(data);
      localStorage.setItem('irts.leads', JSON.stringify(store));
    } catch (error) { /* stockage indisponible */ }
    var repli = document.getElementById('repli');
    if (repli) repli.style.display = 'block';
  }
  document.getElementById('lead-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var data = Object.fromEntries(new FormData(event.target).entries());
    data.page = ${JSON.stringify(page.slug)};
    data.recu = new Date().toISOString();
    event.target.style.display = 'none';
    document.getElementById('ok').style.display = 'block';
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
      .then(function (reponse) { if (!reponse.ok) secours(data); })
      .catch(function () { secours(data); });
  });
</script>
</body></html>`;
}
