// Vista de bitácora de auditoría para el panel administrativo.
// Muestra el historial de acciones registradas en state.auditLog en modo solo lectura,
// sin botones para editar ni eliminar registros.

import { ScrollText, CalendarClock } from 'lucide-react';
import { PageHead, Empty } from '../components/ui';
import { fmtDateTime } from '../utils';

export default function Audit({ state }) {
  // Respaldo con arreglo vacío por si aún no existe auditLog en el documento de Firestore
  const { auditLog = [] } = state;

  // Tabla de solo lectura con fecha, administrador responsable, acción y objetivo afectado
  return (
    <div className="page">
      <PageHead eyebrow="Seguridad y Control" icon={ScrollText} title="Bitácora de" accent="auditoría"
        desc="Registro inmutable de todas las acciones administrativas realizadas en el Centro de Mando." />

      <div className="card flush">
        {auditLog.length === 0 ? (
          <Empty icon={ScrollText} title="Bitácora vacía" text="Aún no hay acciones registradas en el sistema." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Fecha / Hora</th><th>Administrador</th><th>Acción</th><th>Objetivo afectado</th></tr></thead>
              <tbody>
                {auditLog.map(l => (
                  <tr key={l.id}>
                    <td className="dim"><CalendarClock size={12} style={{ display: 'inline', marginRight: 6, marginBottom: -2 }} /> {fmtDateTime(new Date(l.ts))}</td>
                    <td><b>{l.actor}</b></td>
                    <td style={{ color: 'var(--ember-2)' }}>{l.action}</td>
                    <td>{l.target || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
