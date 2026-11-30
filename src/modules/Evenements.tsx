/**
 * Preparation d'evenement.
 *
 * Le module Projets suit l'avancement et la rentabilite d'une affaire ; celui-ci
 * prepare la date elle-meme. Trois choses qu'on ne peut pas faire ailleurs :
 * creer, annuler et supprimer un evenement ; engager et contractualiser les
 * intervenants — regie, DJ, securite, accueil, secouristes — avec leurs heures
 * de convocation ; et chiffrer le cout de revient complet, poste par poste,
 * jusqu'au prix de vente qui tient la marge visee.
 *
 * Un evenement est un projet : meme fiche, meme client, memes documents. Il n'y
 * a pas deux listes a tenir.
 */
import { Fragment, useCallback, useMemo, useState } from 'react';
import { useStore } from '../core/store';
import { useNav } from '../core/nav';
import {
  COST_LABEL,
  bookingCost,
  bookingRevenue,
  daysBetween,
  docTotals,
  eventCosting,
} from '../core/calc';
import { ROLE_LABEL, openPrintable, renderContractHTML } from '../core/documents';
import type {
  BookingKind,
  ContractStatus,
  CostCategory,
  EntityId,
  EventBooking,
  EventCostLine,
  EventRole,
  Project,
  ProjectStatus,
} from '../core/types';
import { addDays, esc, formatDate, money, money0, num, sum, today, uid } from '../core/utils';
import { Badge, Card, ConfirmDialog, EmptyState, Field, Modal, PageHeader, Tabs } from '../ui/kit';
import { StatTile } from '../ui/charts';
import { CategorySelect } from '../ui/CategoryManager';

const ROLES: EventRole[] = [
  'regie', 'son', 'lumiere', 'video', 'structure', 'dj', 'artiste',
  'securite', 'accueil', 'secouriste', 'bar', 'cuisine', 'logistique', 'nettoyage', 'autre',
];

/** Pastille de corps de metier : l'icone double le libelle, jamais la couleur seule. */
const ROLE_ICON: Record<EventRole, string> = {
  regie: '🎛', son: '🔊', lumiere: '💡', video: '📺', structure: '🏗', dj: '🎧',
  artiste: '🎤', securite: '🛡', accueil: '🎟', secouriste: '⛑', bar: '🍺',
  cuisine: '🍳', logistique: '📦', nettoyage: '🧹', autre: '•',
};

const CONTRACT_LABEL: Record<ContractStatus, { label: string; tone: 'neutre' | 'good' | 'warning' | 'critical'; icon: string }> = {
  'a-etablir': { label: 'À établir', tone: 'critical', icon: '○' },
  envoye: { label: 'Envoyé', tone: 'warning', icon: '◐' },
  signe: { label: 'Signé', tone: 'good', icon: '✔' },
  annule: { label: 'Annulé', tone: 'neutre', icon: '×' },
};

const STATUS_LABEL: Record<ProjectStatus, { label: string; tone: 'neutre' | 'good' | 'warning' | 'info'; icon: string }> = {
  preparation: { label: 'En préparation', tone: 'warning', icon: '◔' },
  confirme: { label: 'Confirmé', tone: 'info', icon: '◑' },
  'en-cours': { label: 'En cours', tone: 'good', icon: '▶' },
  termine: { label: 'Terminé', tone: 'neutre', icon: '✔' },
  annule: { label: 'Annulé', tone: 'neutre', icon: '×' },
};

const COST_CATEGORIES: CostCategory[] = [
  'materiel', 'personnel', 'prestataire', 'transport', 'logistique', 'droits', 'assurance', 'divers',
];

/** Jalons de preparation proposes a la creation d'un evenement. */
const CHECKLIST_MODELE = [
  'Valider le devis et la date avec le client',
  'Réserver le matériel au parc',
  'Engager l’équipe technique',
  'Engager les prestataires (DJ, sécurité, secours)',
  'Établir et envoyer les contrats',
  'Déclarer la SACEM',
  'Vérifier les assurances et les autorisations',
  'Établir la feuille de route et la diffuser',
  'Organiser le transport et le chargement',
  'Débriefer et facturer le solde',
];

function emptyEvent(entity: EntityId, clientId: string): Project {
  return {
    id: uid('prj'),
    entity,
    name: '',
    clientId,
    status: 'preparation',
    start: addDays(today(), 30),
    end: addDays(today(), 30),
    venue: '',
    address: '',
    categoryId: null,
    budget: 0,
    manager: '',
    cancelReason: '',
    checklist: CHECKLIST_MODELE.map((label) => ({ id: uid('chk'), label, done: false, owner: '' })),
    notes: '',
  };
}

function emptyBooking(entity: EntityId, projectId: string, start: string, end: string): EventBooking {
  return {
    id: uid('bkg'),
    entity,
    projectId,
    role: 'regie',
    label: '',
    kind: 'interne',
    staffId: null,
    name: '',
    company: '',
    phone: '',
    email: '',
    headcount: 1,
    start,
    end,
    callTime: '09:00',
    dailyCost: 0,
    dailyRate: 0,
    expenses: 0,
    contractStatus: 'a-etablir',
    sentAt: null,
    signedAt: null,
    contractNumber: '',
    notes: '',
  };
}

/* ========================================================================== */

export default function Evenements() {
  const store = useStore();
  const { db, visible, update, defaultEntity, toast, companyOf } = store;
  const { focus, go } = useNav();

  const events = useMemo(() => visible(db.projects), [db.projects, visible]);
  const [openId, setOpenId] = useState<string | null>(focus ?? null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<'actifs' | ProjectStatus>('actifs');

  const rows = useMemo(() => {
    const list = events.filter((event) =>
      filter === 'actifs'
        ? event.status === 'preparation' || event.status === 'confirme' || event.status === 'en-cours'
        : event.status === filter,
    );
    return list
      .map((event) => ({
        event,
        costing: eventCosting(
          event,
          db.docs,
          db.products,
          db.bookings.filter((entry) => entry.projectId === event.id),
          db.costLines.filter((entry) => entry.projectId === event.id),
          db.expenses,
          db.staff,
        ),
      }))
      .sort((a, b) => a.event.start.localeCompare(b.event.start));
  }, [events, filter, db.docs, db.products, db.bookings, db.costLines, db.expenses, db.staff]);

  const totaux = useMemo(() => {
    const actifs = events.filter((event) => event.status !== 'annule' && event.status !== 'termine');
    const ids = new Set(actifs.map((event) => event.id));
    const bookings = db.bookings.filter((entry) => ids.has(entry.projectId) && entry.contractStatus !== 'annule');
    return {
      aVenir: actifs.filter((event) => event.start >= today()).length,
      intervenants: sum(bookings, (entry) => Math.max(1, entry.headcount)),
      aSigner: bookings.filter((entry) => entry.contractStatus !== 'signe').length,
      marge: sum(
        actifs.map((event) =>
          eventCosting(
            event,
            db.docs,
            db.products,
            db.bookings.filter((entry) => entry.projectId === event.id),
            db.costLines.filter((entry) => entry.projectId === event.id),
            db.expenses,
            db.staff,
          ),
        ),
        (costing) => costing.margin,
      ),
    };
  }, [events, db.bookings, db.docs, db.products, db.costLines, db.expenses, db.staff]);

  const compte = (status: ProjectStatus) => events.filter((event) => event.status === status).length;

  return (
    <div className="view">
      <PageHeader
        title="Préparation d’événement"
        subtitle="Créer la date, engager les intervenants, établir les contrats et chiffrer le coût de revient"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            + Nouvel événement
          </button>
        }
      />

      <div className="stack">
        <div className="grid g4">
          <StatTile label="Événements à venir" value={String(totaux.aVenir)} deltaLabel="En préparation ou confirmés" />
          <StatTile label="Intervenants engagés" value={String(totaux.intervenants)} deltaLabel="Toutes dates actives" />
          <StatTile
            label="Contrats à signer"
            value={String(totaux.aSigner)}
            deltaLabel={totaux.aSigner ? 'À établir ou en attente de retour' : 'Tout est signé'}
          />
          <StatTile label="Marge prévisionnelle" value={money0(totaux.marge)} deltaLabel="Produit attendu − coût de revient" />
        </div>

        <Card title="Événements" flush>
          <div style={{ padding: '0 14px' }}>
            <Tabs
              tabs={[
                { id: 'actifs', label: 'À préparer', count: rows.length && filter === 'actifs' ? rows.length : undefined },
                { id: 'preparation', label: 'En préparation', count: compte('preparation') },
                { id: 'confirme', label: 'Confirmés', count: compte('confirme') },
                { id: 'termine', label: 'Terminés', count: compte('termine') },
                { id: 'annule', label: 'Annulés', count: compte('annule') },
              ]}
              active={filter}
              onChange={(id) => setFilter(id as typeof filter)}
            />
          </div>

          {rows.length ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Événement</th>
                    <th>Dates</th>
                    <th>Équipe</th>
                    <th>Contrats</th>
                    <th className="num">Coût de revient</th>
                    <th className="num">Marge</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ event, costing }) => {
                    const client = db.clients.find((entry) => entry.id === event.clientId);
                    const statut = STATUS_LABEL[event.status];
                    return (
                      <tr key={event.id} className="clickable" onClick={() => setOpenId(event.id)}>
                        <td>
                          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{event.name}</div>
                          <div className="small dim">
                            {client?.name ?? '—'} · {event.venue || 'lieu à définir'} · {companyOf(event.entity).name}
                          </div>
                        </td>
                        <td className="small">
                          {formatDate(event.start)}
                          {event.end !== event.start ? ` → ${formatDate(event.end)}` : ''}
                          <div className="dim">{num(daysBetween(event.start, event.end))} jour(s)</div>
                        </td>
                        <td className="num tnum">{costing.headcount || '—'}</td>
                        <td>
                          {costing.unsigned ? (
                            <Badge tone="warning" icon="◐">
                              {costing.unsigned} à signer
                            </Badge>
                          ) : costing.headcount ? (
                            <Badge tone="good" icon="✔">
                              Complets
                            </Badge>
                          ) : (
                            <span className="small dim">—</span>
                          )}
                        </td>
                        <td className="num tnum">{money0(costing.cost)}</td>
                        <td className="num tnum" style={{ color: costing.margin < 0 ? 'var(--critical)' : undefined }}>
                          {money0(costing.margin)}
                          <div className="small dim">{num(costing.marginRate * 100, 1)} %</div>
                        </td>
                        <td>
                          <Badge tone={statut.tone} icon={statut.icon}>
                            {statut.label}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              mark="🗓"
              title="Aucun événement dans cette vue"
              hint="Créez une date : la fiche réunit la préparation, les intervenants et le budget."
              action={
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  + Nouvel événement
                </button>
              }
            />
          )}
        </Card>
      </div>

      {creating ? (
        <EventForm
          value={emptyEvent(defaultEntity, db.clients.find((entry) => entry.entity === defaultEntity)?.id ?? db.clients[0]?.id ?? '')}
          onClose={() => setCreating(false)}
          onSave={(event) => {
            update((draft) => void draft.projects.unshift(event));
            setCreating(false);
            setOpenId(event.id);
            toast(`Événement « ${event.name} » créé.`, 'succes');
          }}
        />
      ) : null}

      {openId ? <EventSheet projectId={openId} onClose={() => setOpenId(null)} onGo={go} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------ fiche complete */

function EventSheet({ projectId, onClose, onGo }: { projectId: string; onClose: () => void; onGo: (view: 'devis' | 'planning' | 'studio', id?: string) => void }) {
  const { db, update, companyOf, toast } = useStore();
  const [tab, setTab] = useState<'preparation' | 'equipe' | 'budget'>('preparation');
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const project = db.projects.find((entry) => entry.id === projectId);
  const bookings = useMemo(
    () => db.bookings.filter((entry) => entry.projectId === projectId),
    [db.bookings, projectId],
  );
  const costLines = useMemo(
    () => db.costLines.filter((entry) => entry.projectId === projectId),
    [db.costLines, projectId],
  );
  const costing = useMemo(
    () => (project ? eventCosting(project, db.docs, db.products, bookings, costLines, db.expenses, db.staff) : null),
    [project, db.docs, db.products, bookings, costLines, db.expenses, db.staff],
  );

  if (!project || !costing) return null;
  const client = db.clients.find((entry) => entry.id === project.clientId);
  const statut = STATUS_LABEL[project.status];

  return (
    <>
      <Modal
        title={project.name}
        subtitle={`${companyOf(project.entity).name} · ${client?.name ?? '—'} · ${formatDate(project.start)}${project.end !== project.start ? ` → ${formatDate(project.end)}` : ''}`}
        size="xl"
        onClose={onClose}
        footer={
          <>
            {project.status !== 'annule' ? (
              <button type="button" className="btn" onClick={() => setCancelling(true)}>
                Annuler l’événement
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  update((draft) => {
                    const target = draft.projects.find((entry) => entry.id === projectId);
                    if (target) {
                      target.status = 'preparation';
                      target.cancelReason = '';
                    }
                  })
                }
              >
                Réactiver
              </button>
            )}
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              Supprimer
            </button>
            <span className="spacer" />
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              Modifier la fiche
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Fermer
            </button>
          </>
        }
      >
        {project.status === 'annule' ? (
          <div style={{ marginBottom: 12 }}>
            <Badge tone="critical" icon="×">
              Événement annulé{project.cancelReason ? ` — ${project.cancelReason}` : ''}
            </Badge>
          </div>
        ) : null}

        <div className="grid g4" style={{ marginBottom: 14 }}>
          <StatTile label="Coût de revient" value={money0(costing.cost)} deltaLabel="Tous postes confondus" />
          <StatTile
            label="Produit attendu"
            value={money0(costing.revenue)}
            deltaLabel={
              costing.revenueSource === 'facture'
                ? `${money0(costing.invoiced)} déjà facturé`
                : costing.revenueSource === 'devis'
                  ? `Devis émis${costing.quoted ? ` · ${money0(costing.quoted)}` : ''}`
                  : `Budget visé${costing.quoted ? ` · ${money0(costing.quoted)} déjà au devis` : ''}`
            }
          />
          <StatTile
            label="Marge"
            value={money0(costing.margin)}
            deltaLabel="du produit attendu"
            delta={costing.marginRate}
          />
          <StatTile
            label="Intervenants"
            value={String(costing.headcount)}
            deltaLabel={costing.unsigned ? `${costing.unsigned} contrat(s) à signer` : 'Contrats complets'}
          />
        </div>

        <Tabs
          tabs={[
            { id: 'preparation', label: 'Préparation' },
            { id: 'equipe', label: 'Intervenants & contrats', count: bookings.length },
            { id: 'budget', label: 'Budget', count: costLines.length },
          ]}
          active={tab}
          onChange={(id) => setTab(id as typeof tab)}
        />

        <div style={{ marginTop: 14 }}>
          {tab === 'preparation' ? <OngletPreparation project={project} statut={statut} onGo={onGo} /> : null}
          {tab === 'equipe' ? <OngletEquipe project={project} bookings={bookings} /> : null}
          {tab === 'budget' ? <OngletBudget project={project} costing={costing} costLines={costLines} /> : null}
        </div>
      </Modal>

      {editing ? (
        <EventForm
          value={project}
          onClose={() => setEditing(false)}
          onSave={(next) => {
            update((draft) => {
              const index = draft.projects.findIndex((entry) => entry.id === next.id);
              if (index >= 0) draft.projects[index] = next;
            });
            setEditing(false);
            toast('Fiche mise à jour.', 'succes');
          }}
        />
      ) : null}

      {cancelling ? (
        <CancelDialog
          onClose={() => setCancelling(false)}
          onConfirm={(reason, dropBookings) => {
            update((draft) => {
              const target = draft.projects.find((entry) => entry.id === projectId);
              if (target) {
                target.status = 'annule';
                target.cancelReason = reason;
              }
              if (dropBookings) {
                for (const booking of draft.bookings) {
                  if (booking.projectId === projectId) booking.contractStatus = 'annule';
                }
              }
            });
            setCancelling(false);
            toast(
              dropBookings
                ? 'Événement annulé, engagements soldés.'
                : 'Événement annulé. Les engagements restent actifs.',
              'alerte',
            );
          }}
        />
      ) : null}

      {deleting ? (
        <ConfirmDialog
          title="Supprimer cet événement ?"
          message={`« ${project.name} », ses ${bookings.length} engagement(s) et ses ${costLines.length} poste(s) de coût seront définitivement supprimés. Les devis et factures rattachés sont conservés.`}
          danger
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            update((draft) => {
              draft.projects = draft.projects.filter((entry) => entry.id !== projectId);
              draft.bookings = draft.bookings.filter((entry) => entry.projectId !== projectId);
              draft.costLines = draft.costLines.filter((entry) => entry.projectId !== projectId);
            });
            setDeleting(false);
            onClose();
            toast('Événement supprimé.', 'alerte');
          }}
        />
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------- onglet préparation */

function OngletPreparation({
  project,
  statut,
  onGo,
}: {
  project: Project;
  statut: { label: string; tone: 'neutre' | 'good' | 'warning' | 'info'; icon: string };
  onGo: (view: 'devis' | 'planning' | 'studio', id?: string) => void;
}) {
  const { db, update } = useStore();
  const docs = db.docs.filter((doc) => doc.projectId === project.id);
  const faits = project.checklist.filter((item) => item.done).length;
  const jours = Math.round((new Date(project.start).getTime() - new Date(today()).getTime()) / 86400000);

  return (
    <div className="grid g2" style={{ gap: 18, alignItems: 'start' }}>
      <div className="stack-sm">
        <div className="row" style={{ gap: 8 }}>
          <Badge tone={statut.tone} icon={statut.icon}>
            {statut.label}
          </Badge>
          {project.status !== 'annule' && project.status !== 'termine' ? (
            <Badge tone={jours < 0 ? 'neutre' : jours <= 7 ? 'critical' : jours <= 30 ? 'warning' : 'info'} icon="⏱">
              {jours < 0 ? `Il y a ${Math.abs(jours)} jour(s)` : jours === 0 ? 'Aujourd’hui' : `J−${jours}`}
            </Badge>
          ) : null}
        </div>

        <h3 style={{ margin: '10px 0 4px' }}>
          Check-list de préparation <span className="small dim">{faits} / {project.checklist.length}</span>
        </h3>
        <div className="stack-sm">
          {project.checklist.map((item) => (
            <label key={item.id} className="row" style={{ gap: 8, cursor: 'pointer', padding: '4px 0' }}>
              <input
                type="checkbox"
                checked={item.done}
                onChange={() =>
                  update((draft) => {
                    const target = draft.projects
                      .find((entry) => entry.id === project.id)
                      ?.checklist.find((entry) => entry.id === item.id);
                    if (target) target.done = !target.done;
                  })
                }
              />
              <span style={{ flex: 1, fontSize: 12.5, textDecoration: item.done ? 'line-through' : undefined, opacity: item.done ? 0.55 : 1 }}>
                {item.label}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                title="Retirer ce jalon"
                onClick={(event) => {
                  event.preventDefault();
                  update((draft) => {
                    const target = draft.projects.find((entry) => entry.id === project.id);
                    if (target) target.checklist = target.checklist.filter((entry) => entry.id !== item.id);
                  });
                }}
              >
                ×
              </button>
            </label>
          ))}
          <AjoutJalon projectId={project.id} />
        </div>
      </div>

      <div className="stack-sm">
        <h3 style={{ marginBottom: 4 }}>Lieu</h3>
        <div className="small">
          {project.venue || '—'}
          {project.address ? <div className="dim">{project.address}</div> : null}
        </div>

        <h3 style={{ margin: '12px 0 4px' }}>Documents rattachés</h3>
        {docs.length ? (
          <div className="stack-sm">
            {docs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                className="row"
                style={{ gap: 8, background: 'transparent', border: 0, padding: '4px 0', color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}
                onClick={() => onGo(doc.kind === 'devis' ? 'devis' : 'devis', doc.id)}
              >
                <span className="mono small">{doc.number}</span>
                <span className="truncate small" style={{ flex: 1 }}>{doc.title}</span>
                <span className="small tnum">{money0(docTotals(doc, db.products).netHT)}</span>
              </button>
            ))}
          </div>
        ) : (
          <span className="small dim">Aucun devis ni facture rattaché à cet événement.</span>
        )}

        <h3 style={{ margin: '12px 0 4px' }}>Notes</h3>
        <textarea
          rows={5}
          value={project.notes}
          placeholder="Contraintes du lieu, accès, horaires de montage, interlocuteurs…"
          onChange={(event) =>
            update((draft) => {
              const target = draft.projects.find((entry) => entry.id === project.id);
              if (target) target.notes = event.target.value;
            })
          }
        />

        <div className="row row-wrap" style={{ gap: 6, marginTop: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => onGo('planning')}>
            Voir le planning général
          </button>
          <button type="button" className="btn btn-sm" onClick={() => onGo('studio')}>
            Ouvrir le Studio 3D
          </button>
        </div>
      </div>
    </div>
  );
}

function AjoutJalon({ projectId }: { projectId: string }) {
  const { update } = useStore();
  const [label, setLabel] = useState('');
  const ajouter = () => {
    const texte = label.trim();
    if (!texte) return;
    update((draft) => {
      const target = draft.projects.find((entry) => entry.id === projectId);
      if (target) target.checklist.push({ id: uid('chk'), label: texte, done: false, owner: '' });
    });
    setLabel('');
  };
  return (
    <div className="row" style={{ gap: 6, marginTop: 4 }}>
      <input
        value={label}
        placeholder="Ajouter un jalon…"
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            ajouter();
          }
        }}
      />
      <button type="button" className="btn btn-sm" onClick={ajouter} disabled={!label.trim()}>
        Ajouter
      </button>
    </div>
  );
}

/* ------------------------------------------------- onglet intervenants & contrats */

function OngletEquipe({ project, bookings }: { project: Project; bookings: EventBooking[] }) {
  const { db, update, companyOf, toast } = useStore();
  const [form, setForm] = useState<EventBooking | null>(null);
  const [suppression, setSuppression] = useState<EventBooking | null>(null);

  // Regroupement par corps de metier : c'est ainsi qu'on verifie une equipe.
  const parRole = useMemo(() => {
    const map = new Map<EventRole, EventBooking[]>();
    for (const booking of bookings) {
      const list = map.get(booking.role) ?? [];
      list.push(booking);
      map.set(booking.role, list);
    }
    return [...map.entries()].sort((a, b) => ROLES.indexOf(a[0]) - ROLES.indexOf(b[0]));
  }, [bookings]);

  const patch = useCallback(
    (id: string, changes: Partial<EventBooking>) =>
      update((draft) => {
        const target = draft.bookings.find((entry) => entry.id === id);
        if (target) Object.assign(target, changes);
      }),
    [update],
  );

  const imprimerContrat = (booking: EventBooking) => {
    const company = companyOf(booking.entity);
    const numero = booking.contractNumber || `${company.quotePrefix.replace('DEV', 'CTR')}-${String(bookings.length + 1).padStart(4, '0')}`;
    if (!booking.contractNumber) patch(booking.id, { contractNumber: numero });
    const html = renderContractHTML(
      { ...booking, contractNumber: numero },
      project,
      company,
      db.clients.find((entry) => entry.id === project.clientId),
      db.staff,
    );
    if (!openPrintable(html)) toast('Autorisez les fenêtres pop-up pour imprimer le contrat.', 'alerte');
  };

  return (
    <div className="stack">
      <div className="row row-wrap" style={{ gap: 6 }}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setForm(emptyBooking(project.entity, project.id, project.start, project.end))}
        >
          + Engager un intervenant
        </button>
        <button type="button" className="btn btn-sm" onClick={() => imprimerFeuilleDeRoute(project, bookings, db.staff, companyOf(project.entity), toast)}>
          📋 Feuille de route
        </button>
        <span className="spacer" />
        <span className="small dim">
          {sum(bookings.filter((entry) => entry.contractStatus !== 'annule'), (entry) => Math.max(1, entry.headcount))} personne(s) ·
          {' '}{money0(sum(bookings, (entry) => bookingCost(entry, db.staff)))} de coût
        </span>
      </div>

      {bookings.length ? (
        <div className="stack-sm">
          {/* Un seul tableau, des lignes de regroupement par metier : les colonnes
              restent alignees d'un corps de metier a l'autre, ce qui n'est pas
              le cas avec un tableau par groupe. */}
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Intervenant</th>
                  <th>Dates et convocation</th>
                  <th className="num">Nb</th>
                  <th className="num">Coût</th>
                  <th className="num">Refacturé</th>
                  <th>Contrat</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {parRole.map(([role, list]) => (
                  <Fragment key={role}>
                    <tr>
                      <td colSpan={7} style={{ background: 'var(--surface-2)', padding: '6px 10px' }}>
                        <span className="row" style={{ gap: 7 }}>
                          <span aria-hidden="true">{ROLE_ICON[role]}</span>
                          <strong style={{ fontSize: 12 }}>{ROLE_LABEL[role]}</strong>
                          <span className="small dim">
                            {sum(list, (entry) => Math.max(1, entry.headcount))} personne(s)
                          </span>
                        </span>
                      </td>
                    </tr>
                    {list.map((booking) => {
                      const member = booking.staffId ? db.staff.find((entry) => entry.id === booking.staffId) : undefined;
                      const contrat = CONTRACT_LABEL[booking.contractStatus];
                      return (
                        <tr key={booking.id}>
                          <td>
                            <div style={{ fontSize: 12.5 }}>{booking.name || member?.name || '—'}</div>
                            <div className="small dim">
                              {booking.label || ROLE_LABEL[booking.role]}
                              {booking.company ? ` · ${booking.company}` : ''}
                              {booking.kind === 'interne' ? ' · interne' : ''}
                            </div>
                            {booking.phone || booking.email ? (
                              <div className="small dim">{[booking.phone, booking.email].filter(Boolean).join(' · ')}</div>
                            ) : null}
                          </td>
                          <td className="small">
                            {formatDate(booking.start)}
                            {booking.end !== booking.start ? ` → ${formatDate(booking.end)}` : ''}
                            <div className="dim">Convocation {booking.callTime || '—'}</div>
                          </td>
                          <td className="num tnum">{booking.headcount}</td>
                          <td className="num tnum">{money0(bookingCost(booking, db.staff))}</td>
                          <td className="num tnum">{money0(bookingRevenue(booking, db.staff))}</td>
                          <td>
                            <Badge tone={contrat.tone} icon={contrat.icon}>
                              {contrat.label}
                            </Badge>
                            {booking.signedAt ? <div className="small dim">le {formatDate(booking.signedAt)}</div> : null}
                            {!booking.signedAt && booking.sentAt ? (
                              <div className="small dim">envoyé le {formatDate(booking.sentAt)}</div>
                            ) : null}
                          </td>
                          <td className="right">
                            <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                              <button type="button" className="btn btn-sm" title="Éditer le contrat" onClick={() => imprimerContrat(booking)}>
                                📄
                              </button>
                              {booking.contractStatus === 'a-etablir' ? (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  title="Marquer comme envoyé"
                                  onClick={() => patch(booking.id, { contractStatus: 'envoye', sentAt: today() })}
                                >
                                  Envoyé
                                </button>
                              ) : null}
                              {booking.contractStatus === 'envoye' ? (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  title="Marquer comme signé"
                                  onClick={() => patch(booking.id, { contractStatus: 'signe', signedAt: today() })}
                                >
                                  Signé
                                </button>
                              ) : null}
                              <button type="button" className="btn btn-sm" title="Modifier" onClick={() => setForm(booking)}>
                                ✎
                              </button>
                              <button type="button" className="btn btn-sm btn-danger" title="Retirer" onClick={() => setSuppression(booking)}>
                                ×
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <PlanDeCharge project={project} bookings={bookings} />
        </div>
      ) : (
        <EmptyState
          mark="⚇"
          title="Aucun intervenant engagé"
          hint="Régie, son, lumière, DJ, sécurité, accueil, secours : chaque engagement porte son cachet, son heure de convocation et son contrat."
        />
      )}

      {form ? (
        <BookingForm
          value={form}
          project={project}
          onClose={() => setForm(null)}
          onSave={(next) => {
            update((draft) => {
              const index = draft.bookings.findIndex((entry) => entry.id === next.id);
              if (index >= 0) draft.bookings[index] = next;
              else draft.bookings.push(next);
            });
            setForm(null);
            toast('Engagement enregistré.', 'succes');
          }}
        />
      ) : null}

      {suppression ? (
        <ConfirmDialog
          title="Retirer cet engagement ?"
          message={`${suppression.name || db.staff.find((entry) => entry.id === suppression.staffId)?.name || 'Cet intervenant'} sera retiré de l’événement.`}
          danger
          onCancel={() => setSuppression(null)}
          onConfirm={() => {
            update((draft) => {
              draft.bookings = draft.bookings.filter((entry) => entry.id !== suppression.id);
            });
            setSuppression(null);
            toast('Engagement retiré.', 'alerte');
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Plan de charge jour par jour.
 *
 * Qui est sur site, quel jour, a quelle heure : c'est la question qu'on se pose
 * la veille d'un montage, et la reponse n'est lisible ni dans une liste par
 * metier ni dans le planning general, qui raisonne a la semaine.
 */
function PlanDeCharge({ project, bookings }: { project: Project; bookings: EventBooking[] }) {
  const { db } = useStore();
  const jours = useMemo(() => {
    const debut = bookings.reduce((min, entry) => (entry.start < min ? entry.start : min), project.start);
    const fin = bookings.reduce((max, entry) => (entry.end > max ? entry.end : max), project.end);
    const total = Math.min(21, daysBetween(debut, fin));
    return Array.from({ length: total }, (_, index) => addDays(debut, index));
  }, [bookings, project.start, project.end]);

  const actifs = bookings.filter((entry) => entry.contractStatus !== 'annule');

  return (
    <div style={{ marginTop: 16 }}>
      <h3 style={{ marginBottom: 6 }}>Plan de charge</h3>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Jour</th>
              <th className="num">Sur site</th>
              <th>Convocations</th>
            </tr>
          </thead>
          <tbody>
            {jours.map((jour) => {
              const presents = actifs
                .filter((entry) => entry.start <= jour && jour <= entry.end)
                .sort((a, b) => (a.callTime || '').localeCompare(b.callTime || ''));
              return (
                <tr key={jour} className={jour === project.start ? 'row-accent' : undefined}>
                  <td className="small">
                    {formatDate(jour)}
                    {jour === project.start ? <div className="dim">Jour J</div> : null}
                  </td>
                  <td className="num tnum">{sum(presents, (entry) => Math.max(1, entry.headcount)) || '—'}</td>
                  <td className="small">
                    {presents.length ? (
                      <div className="row row-wrap" style={{ gap: 6 }}>
                        {presents.map((entry) => (
                          <span key={entry.id} className="badge">
                            <span aria-hidden="true">{ROLE_ICON[entry.role]}</span>
                            {entry.callTime || '—'} ·{' '}
                            {entry.name || db.staff.find((person) => person.id === entry.staffId)?.name || ROLE_LABEL[entry.role]}
                            {entry.headcount > 1 ? ` ×${entry.headcount}` : ''}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="dim">Personne</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Feuille de route imprimable : ce qu'on diffuse a l'equipe la veille. */
function imprimerFeuilleDeRoute(
  project: Project,
  bookings: EventBooking[],
  staff: { id: string; name: string; phone: string }[],
  company: { legalName: string; mark: string; accent: string; phone: string },
  toast: (message: string, tone?: 'info' | 'succes' | 'alerte') => void,
) {
  const actifs = bookings
    .filter((entry) => entry.contractStatus !== 'annule')
    .sort((a, b) => a.start.localeCompare(b.start) || (a.callTime || '').localeCompare(b.callTime || ''));

  const lignes = actifs
    .map((entry) => {
      const member = entry.staffId ? staff.find((person) => person.id === entry.staffId) : undefined;
      return `<tr>
        <td>${esc(formatDate(entry.start))}${entry.end !== entry.start ? ` → ${esc(formatDate(entry.end))}` : ''}</td>
        <td><strong>${esc(entry.callTime || '—')}</strong></td>
        <td>${esc(ROLE_LABEL[entry.role])}</td>
        <td>${esc(entry.name || member?.name || '—')}${entry.company ? `<div style="color:#6b7078;font-size:10px">${esc(entry.company)}</div>` : ''}</td>
        <td>${esc(entry.phone || member?.phone || '')}</td>
        <td>${entry.headcount > 1 ? `×${entry.headcount}` : ''}</td>
        <td style="color:#4a4f57">${esc(entry.notes)}</td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Feuille de route — ${esc(project.name)}</title>
<style>
 @page { size: A4 landscape; margin: 12mm; }
 body { font-family:"Helvetica Neue",Arial,sans-serif; color:#16181d; margin:0; font-size:11px; }
 header { display:flex; align-items:center; gap:12px; border-bottom:3px solid ${company.accent}; padding-bottom:8px; margin-bottom:10px; }
 .logo { width:36px; height:36px; border-radius:8px; background:${company.accent}; color:#fff; display:grid; place-items:center; font-weight:700; }
 h1 { font-size:15px; margin:0; } .sub { color:#6b7078; font-size:10px; }
 table { border-collapse:collapse; width:100%; }
 th,td { padding:5px 7px; border-bottom:1px solid #e6e8eb; text-align:left; vertical-align:top; }
 th { font-size:8.5px; text-transform:uppercase; letter-spacing:.06em; color:#7b8089; }
 .noprint button { position:fixed; top:10px; right:10px; font:inherit; padding:8px 14px; border:0; border-radius:8px; background:${company.accent}; color:#fff; cursor:pointer; }
 @media print { .noprint { display:none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()">Imprimer / PDF</button></div>
<header><div class="logo">${esc(company.mark)}</div>
 <div><h1>Feuille de route — ${esc(project.name)}</h1>
 <div class="sub">${esc(company.legalName)} · ${esc(project.venue)}${project.address ? ` — ${esc(project.address)}` : ''} · Régie : ${esc(project.manager || '—')} · ${esc(company.phone)}</div></div>
</header>
<table>
 <thead><tr><th>Dates</th><th>Convocation</th><th>Poste</th><th>Intervenant</th><th>Téléphone</th><th>Nb</th><th>Consignes</th></tr></thead>
 <tbody>${lignes || '<tr><td colspan="7">Aucun intervenant engagé.</td></tr>'}</tbody>
</table>
${project.notes ? `<p style="margin-top:10px;color:#4a4f57"><strong>Notes :</strong> ${esc(project.notes)}</p>` : ''}
</body></html>`;

  if (!openPrintable(html)) toast('Autorisez les fenêtres pop-up pour imprimer la feuille de route.', 'alerte');
}

/* --------------------------------------------------------------- onglet budget */

function OngletBudget({
  project,
  costing,
  costLines,
}: {
  project: Project;
  costing: ReturnType<typeof eventCosting>;
  costLines: EventCostLine[];
}) {
  const { update, toast } = useStore();
  const [cible, setCible] = useState(0.35);
  const [form, setForm] = useState<EventCostLine | null>(null);

  const conseille = costing.target(cible);
  const ecart = conseille - costing.revenue;

  return (
    <div className="stack">
      <div className="grid g2" style={{ gap: 18, alignItems: 'start' }}>
        <div>
          <h3 style={{ marginBottom: 6 }}>Coût de revient par poste</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Poste</th>
                  <th className="num">Coût HT</th>
                  <th className="num">Refacturé HT</th>
                  <th className="num">Marge</th>
                </tr>
              </thead>
              <tbody>
                {costing.buckets.map((bucket) => (
                  <tr key={`${bucket.category}-${bucket.label}`}>
                    <td>
                      <div style={{ fontSize: 12.5 }}>{bucket.label}</div>
                      <div className="small dim">{bucket.detail}</div>
                    </td>
                    <td className="num tnum">{money(bucket.cost)}</td>
                    <td className="num tnum">{bucket.revenue ? money(bucket.revenue) : '—'}</td>
                    <td className="num tnum" style={{ color: bucket.revenue && bucket.revenue - bucket.cost < 0 ? 'var(--critical)' : undefined }}>
                      {bucket.revenue ? money(bucket.revenue - bucket.cost) : '—'}
                    </td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700 }}>
                  <td>Total</td>
                  <td className="num tnum">{money(costing.cost)}</td>
                  <td className="num tnum">{money(costing.revenue)}</td>
                  <td className="num tnum" style={{ color: costing.margin < 0 ? 'var(--critical)' : undefined }}>
                    {money(costing.margin)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="small dim" style={{ marginTop: 6 }}>
            Le matériel, les intervenants et les charges imputées sont repris automatiquement. Les postes
            ci-dessous s’y ajoutent sans doublon.
          </div>
        </div>

        <div className="stack-sm">
          <h3 style={{ marginBottom: 4 }}>Simulateur de prix</h3>
          <Field label={`Taux de marge visé : ${num(cible * 100, 0)} %`}>
            <input
              type="range"
              min={0}
              max={0.7}
              step={0.01}
              value={cible}
              onChange={(event) => setCible(Number(event.target.value))}
            />
          </Field>
          <div className="grid g2" style={{ gap: 8 }}>
            <StatTile label="Prix de vente conseillé" value={money0(conseille)} deltaLabel="HT, pour le taux visé" />
            <StatTile
              label={ecart > 0 ? 'Manque au prix actuel' : 'Marge au-delà de la cible'}
              value={money0(Math.abs(ecart))}
              deltaLabel={costing.revenue ? `Produit actuel ${money0(costing.revenue)}` : 'Aucun produit chiffré'}
            />
          </div>
          <div className="small dim">
            Point mort : l’événement couvre ses coûts à partir de {money0(costing.cost)} HT facturés.
            {costing.margin < 0 ? ' Le produit attendu est en dessous : la date se ferait à perte.' : ''}
          </div>

          {costing.margin < 0 ? (
            <Badge tone="critical" icon="⚠">
              Marge négative — revoir le chiffrage ou les engagements
            </Badge>
          ) : costing.marginRate < 0.2 ? (
            <Badge tone="warning" icon="⚠">
              Marge sous le seuil de 20 %
            </Badge>
          ) : (
            <Badge tone="good" icon="✔">
              Marge de {num(costing.marginRate * 100, 1)} %
            </Badge>
          )}
        </div>
      </div>

      <div>
        <div className="row" style={{ gap: 8, marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>Postes saisis</h3>
          <span className="spacer" />
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() =>
              setForm({
                id: uid('cl'),
                entity: project.entity,
                projectId: project.id,
                label: '',
                category: 'logistique',
                qty: 1,
                unitCost: 0,
                unitPrice: 0,
                notes: '',
              })
            }
          >
            + Ajouter un poste
          </button>
        </div>

        {costLines.length ? (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Libellé</th>
                  <th>Nature</th>
                  <th className="num">Qté</th>
                  <th className="num">Coût unit.</th>
                  <th className="num">Refacturé unit.</th>
                  <th className="num">Total coût</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {costLines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      <div style={{ fontSize: 12.5 }}>{line.label}</div>
                      {line.notes ? <div className="small dim">{line.notes}</div> : null}
                    </td>
                    <td className="small muted">{COST_LABEL[line.category]}</td>
                    <td className="num tnum">{num(line.qty)}</td>
                    <td className="num tnum">{money(line.unitCost)}</td>
                    <td className="num tnum">{line.unitPrice ? money(line.unitPrice) : '—'}</td>
                    <td className="num tnum">{money(line.qty * line.unitCost)}</td>
                    <td className="right">
                      <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                        <button type="button" className="btn btn-sm" onClick={() => setForm(line)}>
                          ✎
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() =>
                            update((draft) => {
                              draft.costLines = draft.costLines.filter((entry) => entry.id !== line.id);
                            })
                          }
                        >
                          ×
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <span className="small dim">
            Aucun poste saisi. SACEM, assurance, carburant, péages, repas, hébergement, nacelle : tout ce qui
            ne vient ni du devis ni des engagements se saisit ici.
          </span>
        )}
      </div>

      {form ? (
        <CostLineForm
          value={form}
          onClose={() => setForm(null)}
          onSave={(next) => {
            update((draft) => {
              const index = draft.costLines.findIndex((entry) => entry.id === next.id);
              if (index >= 0) draft.costLines[index] = next;
              else draft.costLines.push(next);
            });
            setForm(null);
            toast('Poste enregistré.', 'succes');
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ formulaires */

function EventForm({ value, onClose, onSave }: { value: Project; onClose: () => void; onSave: (project: Project) => void }) {
  const { db } = useStore();
  const [draft, setDraft] = useState<Project>({ ...value });
  const set = <K extends keyof Project>(key: K, next: Project[K]) => setDraft((current) => ({ ...current, [key]: next }));

  return (
    <Modal
      title={value.name ? 'Modifier l’événement' : 'Nouvel événement'}
      subtitle="La fiche réunit la préparation, les intervenants et le budget"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn btn-primary" disabled={!draft.name.trim() || !draft.clientId} onClick={() => onSave(draft)}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Société organisatrice">
          <select value={draft.entity} onChange={(event) => set('entity', event.target.value as EntityId)}>
            {db.companies.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nom de l’événement">
          <input value={draft.name} onChange={(event) => set('name', event.target.value)} placeholder="Ex. : Guinguette du bord de Loire — 150 couverts" autoFocus />
        </Field>
        <div className="grid g2" style={{ gap: 10 }}>
          <Field label="Client">
            <select value={draft.clientId} onChange={(event) => set('clientId', event.target.value)}>
              {db.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type d’événement">
            <CategorySelect domain="projet" entity={draft.entity} value={draft.categoryId} onChange={(id) => set('categoryId', id)} />
          </Field>
          <Field label="Début">
            <input type="date" value={draft.start} onChange={(event) => set('start', event.target.value)} />
          </Field>
          <Field label="Fin">
            <input type="date" value={draft.end} onChange={(event) => set('end', event.target.value)} />
          </Field>
          <Field label="Lieu">
            <input value={draft.venue} onChange={(event) => set('venue', event.target.value)} placeholder="Nom du site" />
          </Field>
          <Field label="Régie / responsable">
            <input value={draft.manager} onChange={(event) => set('manager', event.target.value)} />
          </Field>
        </div>
        <Field label="Adresse">
          <input value={draft.address} onChange={(event) => set('address', event.target.value)} />
        </Field>
        <div className="grid g2" style={{ gap: 10 }}>
          <Field label="Budget de vente HT visé" hint="Sert de référence tant qu’aucun devis n’est rattaché">
            <input type="number" min={0} step={50} value={draft.budget} onChange={(event) => set('budget', Number(event.target.value))} />
          </Field>
          <Field label="Statut">
            <select value={draft.status} onChange={(event) => set('status', event.target.value as ProjectStatus)}>
              {(Object.keys(STATUS_LABEL) as ProjectStatus[]).map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABEL[status].label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function BookingForm({
  value,
  project,
  onClose,
  onSave,
}: {
  value: EventBooking;
  project: Project;
  onClose: () => void;
  onSave: (booking: EventBooking) => void;
}) {
  const { db } = useStore();
  const [draft, setDraft] = useState<EventBooking>({ ...value });
  const set = <K extends keyof EventBooking>(key: K, next: EventBooking[K]) =>
    setDraft((current) => ({ ...current, [key]: next }));

  const member = draft.staffId ? db.staff.find((entry) => entry.id === draft.staffId) : undefined;
  const equipe = db.staff.filter((entry) => entry.active);
  const jours = daysBetween(draft.start, draft.end);
  const cout = bookingCost(draft, db.staff);
  const vente = bookingRevenue(draft, db.staff);

  return (
    <Modal
      title={value.name || value.staffId ? 'Modifier l’engagement' : 'Engager un intervenant'}
      subtitle={project.name}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="small dim">
            {jours} jour(s) × {Math.max(1, draft.headcount)} pers. — coût {money(cout)} · refacturé {money(vente)}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={draft.kind === 'interne' ? !draft.staffId : !draft.name.trim()}
            onClick={() => onSave(draft)}
          >
            Enregistrer
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="grid g2" style={{ gap: 10 }}>
          <Field label="Corps de métier">
            <select value={draft.role} onChange={(event) => set('role', event.target.value as EventRole)}>
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_ICON[role]} {ROLE_LABEL[role]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nature">
            <select
              value={draft.kind}
              onChange={(event) => {
                const kind = event.target.value as BookingKind;
                setDraft((current) => ({ ...current, kind, staffId: kind === 'interne' ? current.staffId : null }));
              }}
            >
              <option value="interne">Équipe interne</option>
              <option value="prestataire">Prestataire extérieur</option>
            </select>
          </Field>
        </div>

        <Field label="Mission" hint="Ce qui sera écrit sur le contrat">
          <input
            value={draft.label}
            onChange={(event) => set('label', event.target.value)}
            placeholder={draft.role === 'dj' ? 'DJ set de clôture — 23 h → 02 h' : draft.role === 'securite' ? 'Agents SSIAP 1 — poste jour et nuit' : ROLE_LABEL[draft.role]}
          />
        </Field>

        {draft.kind === 'interne' ? (
          <Field label="Membre de l’équipe">
            <select value={draft.staffId ?? ''} onChange={(event) => set('staffId', event.target.value || null)}>
              <option value="">— choisir —</option>
              {equipe.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name} — {person.role}
                </option>
              ))}
            </select>
            {member ? (
              <div className="small dim" style={{ marginTop: 4 }}>
                Tarifs par défaut : coût {money(member.dailyCost)} / jour, refacturé {money(member.dailyRate)} / jour.
              </div>
            ) : null}
          </Field>
        ) : (
          <div className="grid g2" style={{ gap: 10 }}>
            <Field label="Nom de l’intervenant">
              <input value={draft.name} onChange={(event) => set('name', event.target.value)} />
            </Field>
            <Field label="Société">
              <input value={draft.company} onChange={(event) => set('company', event.target.value)} />
            </Field>
            <Field label="Téléphone">
              <input value={draft.phone} onChange={(event) => set('phone', event.target.value)} />
            </Field>
            <Field label="E-mail">
              <input type="email" value={draft.email} onChange={(event) => set('email', event.target.value)} />
            </Field>
          </div>
        )}

        <div className="grid g4" style={{ gap: 10 }}>
          <Field label="Début">
            <input type="date" value={draft.start} onChange={(event) => set('start', event.target.value)} />
          </Field>
          <Field label="Fin">
            <input type="date" value={draft.end} onChange={(event) => set('end', event.target.value)} />
          </Field>
          <Field label="Convocation">
            <input type="time" value={draft.callTime} onChange={(event) => set('callTime', event.target.value)} />
          </Field>
          <Field label="Effectif">
            <input type="number" min={1} step={1} value={draft.headcount} onChange={(event) => set('headcount', Math.max(1, Number(event.target.value)))} />
          </Field>
        </div>

        <div className="grid g3" style={{ gap: 10 }}>
          <Field label="Coût / jour / pers. HT" hint={draft.kind === 'interne' ? 'Vide = coût chargé du salarié' : undefined}>
            <input type="number" min={0} step={10} value={draft.dailyCost} onChange={(event) => set('dailyCost', Number(event.target.value))} />
          </Field>
          <Field label="Refacturé / jour / pers. HT">
            <input type="number" min={0} step={10} value={draft.dailyRate} onChange={(event) => set('dailyRate', Number(event.target.value))} />
          </Field>
          <Field label="Frais forfaitaires HT" hint="Déplacement, repas, hébergement">
            <input type="number" min={0} step={10} value={draft.expenses} onChange={(event) => set('expenses', Number(event.target.value))} />
          </Field>
        </div>

        <div className="grid g2" style={{ gap: 10 }}>
          <Field label="Contrat">
            <select value={draft.contractStatus} onChange={(event) => set('contractStatus', event.target.value as ContractStatus)}>
              {(Object.keys(CONTRACT_LABEL) as ContractStatus[]).map((status) => (
                <option key={status} value={status}>
                  {CONTRACT_LABEL[status].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Numéro de contrat" hint="Attribué à la première édition">
            <input value={draft.contractNumber} onChange={(event) => set('contractNumber', event.target.value)} />
          </Field>
        </div>

        <Field label="Consignes et particularités" hint="Reprises sur le contrat et la feuille de route">
          <textarea rows={3} value={draft.notes} onChange={(event) => set('notes', event.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CostLineForm({ value, onClose, onSave }: { value: EventCostLine; onClose: () => void; onSave: (line: EventCostLine) => void }) {
  const [draft, setDraft] = useState<EventCostLine>({ ...value });
  const set = <K extends keyof EventCostLine>(key: K, next: EventCostLine[K]) =>
    setDraft((current) => ({ ...current, [key]: next }));

  return (
    <Modal
      title={value.label ? 'Modifier le poste' : 'Ajouter un poste de coût'}
      onClose={onClose}
      footer={
        <>
          <span className="small dim">
            Coût {money(draft.qty * draft.unitCost)} · refacturé {money(draft.qty * draft.unitPrice)}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn btn-primary" disabled={!draft.label.trim()} onClick={() => onSave(draft)}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Libellé">
          <input value={draft.label} onChange={(event) => set('label', event.target.value)} placeholder="Ex. : SACEM — redevance spectacle vivant" autoFocus />
        </Field>
        <Field label="Nature">
          <select value={draft.category} onChange={(event) => set('category', event.target.value as CostCategory)}>
            {COST_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {COST_LABEL[category]}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid g3" style={{ gap: 10 }}>
          <Field label="Quantité">
            <input type="number" min={0} step={1} value={draft.qty} onChange={(event) => set('qty', Number(event.target.value))} />
          </Field>
          <Field label="Coût unitaire HT">
            <input type="number" min={0} step={10} value={draft.unitCost} onChange={(event) => set('unitCost', Number(event.target.value))} />
          </Field>
          <Field label="Refacturé unitaire HT" hint="0 = poste non refacturé">
            <input type="number" min={0} step={10} value={draft.unitPrice} onChange={(event) => set('unitPrice', Number(event.target.value))} />
          </Field>
        </div>
        <Field label="Notes">
          <textarea rows={2} value={draft.notes} onChange={(event) => set('notes', event.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CancelDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason: string, dropBookings: boolean) => void }) {
  const [reason, setReason] = useState('');
  const [drop, setDrop] = useState(true);
  return (
    <Modal
      title="Annuler cet événement ?"
      subtitle="L’événement est conservé avec son historique : rien n’est supprimé"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            Revenir
          </button>
          <button type="button" className="btn btn-danger" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim(), drop)}>
            Annuler l’événement
          </button>
        </>
      }
    >
      <div className="stack">
        <Field label="Motif de l’annulation" hint="Conservé sur la fiche, utile pour les statistiques et les litiges">
          <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. : désistement du client, arrêté préfectoral, météo…" autoFocus />
        </Field>
        <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={drop} onChange={(event) => setDrop(event.target.checked)} />
          Solder aussi les engagements des intervenants
        </label>
        <div className="small dim">
          Attention aux indemnités d’annulation prévues aux contrats signés : moins de 15 jours avant la date,
          50 % du cachet reste dû ; moins de 72 heures, la totalité.
        </div>
      </div>
    </Modal>
  );
}
