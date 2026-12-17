// Vista del inventario y mapa de grifos de Valdivia para operaciones y Bomberos.
// Lee state.grifos desde Firestore, permite filtrar por estado o buscar por ID y ubicación,
// y ofrece exportar el catastro completo a CSV.

import { useState, useMemo } from 'react';
import { Droplets, Search, MapPin, Download } from 'lucide-react';
import { PageHead, Badge, Seg, Empty, Kpi } from '../components/ui';
import LiveMap from '../components/LiveMap';
import { GRIFO_ESTADOS, pct, downloadCSV } from '../utils';

export default function Hydrants({ state }) {
  const { grifos } = state;
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('todos');

  // Si un grifo no trae estado explícito en los datos, se considera operativo por defecto
  const ops = grifos.filter(g => (g.estado || 'operativo') === 'operativo').length;
  
  const search = (q || '').toLowerCase();
  // Filtra primero por la pestaña activa y luego por coincidencia en ID, ubicación o modelo
  const list = useMemo(() => {
    return grifos.filter(g => {
      const e = g.estado || 'operativo';
      if (tab !== 'todos' && e !== tab) return false;
      if (search && !`${g.id} ${g.ubicacion} ${g.modelo}`.toLowerCase().includes(search)) return false;
      return true;
    });
  }, [grifos, tab, search]);

  // Descarga todo el inventario en CSV sin aplicar el filtro ni el límite de 100 filas de la tabla
  const exportCsv = () => {
    downloadCSV('grifos_valdiviapp.csv', grifos.map(g => ({
      id: g.id, ubicacion: g.ubicacion, estado: g.estado || 'operativo',
      modelo: g.modelo, diametro_grifo: g.diam_grifo, diametro_tuberia: g.diam_tub, anio: g.anio, lat: g.lat, lng: g.lng
    })));
  };

  // Muestra LiveMap solo con la capa de grifos y limita la tabla a 100 filas para mantener fluida la vista
  return (
    <div className="page">
      <PageHead eyebrow="Módulo 3 · Operaciones" icon={Droplets} title="Red de" accent="grifos"
        desc="Visualización del inventario de grifos de la ciudad, sus diámetros y estado de mantenimiento.">
        <button className="btn" onClick={exportCsv}><Download size={15} /> Exportar inventario</button>
      </PageHead>

      <div className="grid g-main mb" style={{ marginBottom: 20 }}>
        <div className="card" style={{ padding: 10 }}>
          <LiveMap grifos={grifos} height={360} toggles={false} defaultLayers={{ grifos: true }} />
        </div>
        <div className="grid g-2">
          <Kpi icon={Droplets} label="Grifos totales" value={grifos.length} accent="#3d8bff" />
          <Kpi icon={MapPin} label="Operativos" value={ops} accent="#34d399" suffix={`(${pct(ops, grifos.length)}%)`} />
        </div>
      </div>

      <div className="card flush">
        <div className="row wrap between" style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)' }}>
          <Seg id="grifos-tabs" value={tab} onChange={setTab} options={[
            { value: 'todos', label: 'Inventario completo', n: grifos.length },
            { value: 'operativo', label: 'Operativos', n: ops },
            { value: 'mantencion', label: 'En mantención', n: grifos.length - ops }
          ]} />
          <div className="search">
            <Search size={15} />
            <input placeholder="ID o ubicación…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
        </div>

        {list.length === 0 ? (
          <Empty icon={Droplets} title="Sin resultados" text="No hay grifos con ese criterio." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>ID</th><th>Ubicación</th><th>Estado</th><th>Modelo</th><th>Diám. Grifo</th><th>Diám. Tub</th><th>Año</th></tr></thead>
              <tbody>
                {list.slice(0, 100).map(g => {
                  const e = GRIFO_ESTADOS[g.estado || 'operativo'];
                  return (
                    <tr key={g.id}>
                      <td className="mono" style={{ fontWeight: 700 }}>{g.id.replace('g_', '#')}</td>
                      <td><b>{g.ubicacion}</b></td>
                      <td><Badge color={e.color} dot>{e.label}</Badge></td>
                      <td>{g.modelo}</td>
                      <td>{g.diam_grifo} mm</td>
                      <td>{g.diam_tub} mm</td>
                      <td className="dim">{g.anio}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.length > 100 && <div className="empty" style={{ padding: 20 }}>Mostrando primeros 100 de {list.length} resultados. Usa el buscador para filtrar.</div>}
          </div>
        )}
      </div>
      {/* Atribución obligatoria de la fuente oficial de datos de Bomberos de Chile */}
      <div style={{
        marginTop: 24,
        padding: 14,
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        fontSize: 12,
        color: 'var(--text-2)'
      }}>
        <b style={{ color: 'var(--text)' }}>🚒 Atribución y Fuentes de Datos:</b>
        <p style={{ margin: '4px 0 0 0', color: 'var(--text-2)' }}>
          Datos públicos del <b>Sistema de Información Geográfica de Bomberos de Chile (sig.bomberos.cl)</b>, consultados en octubre de 2026; condiciones de uso y convenios formales por confirmar con las entidades competentes.
        </p>
      </div>
    </div>
  );
}
