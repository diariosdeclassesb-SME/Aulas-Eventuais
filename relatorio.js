// relatorio.js
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const br = (s) => s ? s.split('-').reverse().join('/') : '-';

let isAdmin = false;
let escolaNomeUsuario = '';
let linhas = [];   // registros da ficha carregados
let resumoRH = []; // lista geral

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;
    const perfil = await obterPerfil(user.id);
    isAdmin = perfil?.tipo === 'admin';
    if (!isAdmin && perfil?.escola_id) {
        const { data: esc1 } = await window.supabase.from('escolas').select('nome').eq('id', perfil.escola_id).single();
        escolaNomeUsuario = esc1?.nome || '';
    }

    $('btnVoltar').onclick = () => window.location.href = isAdmin ? 'dashboard-admin.html' : 'dashboard-escola.html';

    if (isAdmin) {
        $('tabRH').style.display = '';
        $('divEscola').style.display = '';
        $('btnMarcarTodos').style.display = '';
        const { data: escolas } = await window.supabase.from('escolas').select('id, nome').order('nome');
        $('filtroEscola').innerHTML += (escolas || []).map(e => `<option value="${e.id}">${esc(e.nome)}</option>`).join('');
    }

    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        $('secFicha').style.display = b.dataset.modo === 'ficha' ? 'block' : 'none';
        $('secRH').style.display = b.dataset.modo === 'rh' ? 'block' : 'none';
        if (b.dataset.modo === 'rh') $('btnGerarRH').click(); // atualiza a lista sempre que abrir a aba
    }));

    montarCiclos();
    const { data: ev } = await window.supabase.from('professores').select('id, nome')
        .eq('tipo_vinculo', 'eventual').eq('ativo', true).order('nome');
    $('filtroProfessor').innerHTML = '<option value="">Selecione...</option>' +
        (ev || []).map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
});

// ===== CICLOS 20 a 19 =====
function montarCiclos() {
    const hoje = new Date();
    let ano = hoje.getFullYear(), mes = hoje.getMonth();
    if (hoje.getDate() < 20) mes -= 1;
    const sel = $('selCiclo');
    sel.innerHTML = '';
    for (let i = 0; i < 18; i++) {
        const ini = new Date(ano, mes - i, 20), fim = new Date(ano, mes - i + 1, 19);
        const o = document.createElement('option');
        o.value = `${iso(ini)}|${iso(fim)}`;
        o.textContent = `${br(iso(ini))} a ${br(iso(fim))}`;
        sel.appendChild(o);
    }
    sel.onchange = aplicarCiclo;
    aplicarCiclo();
}
function aplicarCiclo() {
    const [i, f] = $('selCiclo').value.split('|');
    $('dataIni').value = i; $('dataFim').value = f;
}
const periodo = () => ({ ini: $('dataIni').value, fim: $('dataFim').value });

// ===== FICHA INDIVIDUAL =====
$('btnBuscar').addEventListener('click', async () => {
    const prof = $('filtroProfessor').value;
    const { ini, fim } = periodo();
    if (!prof) return mostrarToast('Selecione um professor.', 'warning');
    if (!ini || !fim) return mostrarToast('Informe o período.', 'warning');

    let q = window.supabase.from('substituicoes_dias').select(`
        id, data, qtd_aulas, periodo, pago, pago_em,
        substituicoes!inner (escola_id, professor_substituto_id, tipo_substituto, escolas(nome),
            ausencias(sem_professor, professores:professor_titular_id(nome), disciplinas(nome)))`)
        .eq('substituicoes.professor_substituto_id', prof)
        .eq('substituicoes.tipo_substituto', 'eventual')
        .eq('substituicoes.cancelado', false)
        .gte('data', ini).lte('data', fim).order('data').limit(1000);
    if ($('filtroEscola').value) q = q.eq('substituicoes.escola_id', $('filtroEscola').value);

    const { data, error } = await q;
    if (error) return mostrarToast(error.message, 'error');

    const brutas = (data || []).map(d => ({
        id: d.id, data: d.data, aulas: d.qtd_aulas, pago: d.pago, pago_em: d.pago_em,
        escola: d.substituicoes.escolas?.nome || '-',
        ausente: d.substituicoes.ausencias?.sem_professor ? 'Sem professor' : (d.substituicoes.ausencias?.professores?.nome || '-'),
        disciplina: d.substituicoes.ausencias?.disciplinas?.nome || '-'
    }));
    // Soma os períodos do mesmo dia (mesma escola, professor substituído e disciplina)
    const mapa = new Map();
    brutas.forEach(b => {
        const k = [b.data, b.escola, b.ausente, b.disciplina].join('|');
        const g = mapa.get(k) || { ids: [], data: b.data, escola: b.escola, ausente: b.ausente, disciplina: b.disciplina, aulas: 0, pago: true, pago_em: null };
        g.ids.push(b.id); g.aulas += b.aulas; g.pago = g.pago && b.pago;
        if (b.pago_em && (!g.pago_em || b.pago_em > g.pago_em)) g.pago_em = b.pago_em;
        mapa.set(k, g);
    });
    linhas = [...mapa.values()].sort((a, b) => a.data.localeCompare(b.data));
    if (!linhas.length) { $('divResultado').style.display = 'none'; return mostrarToast('Nenhum registro no período.', 'warning'); }
    renderFicha();
});
$('filtroStatus').addEventListener('change', () => linhas.length && renderFicha());

const visiveis = () => linhas.filter(l => {
    const s = $('filtroStatus').value;
    return !s || (s === 'pago' ? l.pago : !l.pago);
});
const dataPagto = (l) => l.pago && l.pago_em ? new Date(l.pago_em).toLocaleDateString('pt-BR') : '';

function renderFicha() {
    $('tabelaFicha').querySelector('tbody').innerHTML = visiveis().map(l => `
        <tr>
            <td>${l.pago ? `🔒 Conferido${isAdmin ? ` <button type="button" class="btn-secondary" style="padding:2px 8px;font-size:12px" onclick="estornar([${l.ids}])">Estornar</button>` : ''}` : (isAdmin ? `<input type="checkbox" style="width:auto" onchange="marcar([${l.ids}], this.checked, this)">` : '⏳ Pendente')}</td>
            <td>${br(l.data)}</td><td>${esc(l.escola)}</td><td>${esc(l.ausente)}</td>
            <td>${esc(l.disciplina)}</td><td>${l.aulas}</td>
            <td id="pg-${l.ids[0]}">${dataPagto(l)}</td>
        </tr>`).join('');
    atualizarTotais();
    $('divResultado').style.display = 'block';
}

function totaisFicha(lista) {
    const soma = (arr) => arr.reduce((a, l) => a + l.aulas, 0);
    return {
        aulas: soma(lista), dias: new Set(lista.map(l => l.data)).size,
        pagas: soma(lista.filter(l => l.pago)), pendentes: soma(lista.filter(l => !l.pago))
    };
}
function atualizarTotais() {
    const t = totaisFicha(linhas);
    $('totais').innerHTML = `<b>Total de aulas:</b> ${t.aulas} &nbsp;|&nbsp; <b>Dias trabalhados:</b> ${t.dias}<br>
        <span style="color:#38a169"><b>Conferidas:</b> ${t.pagas}</span> &nbsp;|&nbsp;
        <span style="color:#dd6b20"><b>Pendentes:</b> ${t.pendentes}</span>`;
}

// Salva a conferência no banco (registro permanente)
window.marcar = async (ids, valor, el) => {
    const { data: qtd, error } = await window.supabase.rpc('rpc_marcar_pago', { p_ids: ids, p_pago: valor });
    if (error) {
        if (el) el.checked = !valor;
        return mostrarToast(error.message, 'error');
    }
    if (!qtd) {
        if (el) el.checked = !valor;
        return mostrarToast('Nada foi salvo no banco. Confirme que o migracao_3.sql foi executado e que você está logado como administrador.', 'error');
    }
    linhas.forEach(l => {
        if (!l.ids.some(i => ids.includes(i))) return;
        l.pago = valor; l.pago_em = valor ? new Date().toISOString() : null;
        const c = $('pg-' + l.ids[0]); if (c) c.textContent = dataPagto(l);
    });
    atualizarTotais();
};

$('btnMarcarTodos').addEventListener('click', async () => {
    const ids = visiveis().filter(l => !l.pago).flatMap(l => l.ids);
    if (!ids.length) return mostrarToast('Não há registros pendentes.', 'warning');
    if (!confirm(`Marcar ${ids.length} registro(s) como conferido(s)?`)) return;
    await marcar(ids, true);
    renderFicha();
    mostrarToast('Registros conferidos e salvos.');
});

// ===== LISTA GERAL RH =====
$('btnGerarRH').addEventListener('click', async () => {
    const { ini, fim } = periodo();
    if (!ini || !fim) return mostrarToast('Informe o período.', 'warning');
    const { data, error } = await window.supabase.rpc('rpc_relatorio_rh', { p_inicio: ini, p_fim: fim });
    if (error) return mostrarToast(error.message, 'error');
    resumoRH = data || [];
    if (!resumoRH.length) { $('divRH').style.display = 'none'; return mostrarToast('Nenhum registro no período.', 'warning'); }

    $('tabelaRH').querySelector('tbody').innerHTML = resumoRH.map(r => `
        <tr><td>${esc(r.nome)}</td><td>${r.dias}</td><td><b>${r.total_aulas}</b></td>
        <td style="color:#38a169">${r.aulas_pagas}</td><td style="color:#dd6b20">${r.aulas_pendentes}</td></tr>`).join('');
    $('totalRH').textContent = resumoRH.reduce((a, r) => a + r.total_aulas, 0);
    $('divRH').style.display = 'block';
});

// ===== EXPORTAÇÕES =====
function baixarCSV(nome, cabecalho, rows) {
    const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cabecalho, ...rows].map(r => r.map(cel).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = nome; a.click();
    URL.revokeObjectURL(a.href);
}

async function logoDataUrl() {
    try {
        const b = await (await fetch('Santa Branca Logo.png')).blob();
        return await new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); });
    } catch { return null; }
}

async function novoPDF(titulo, info) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const logo = await logoDataUrl();
    if (logo) doc.addImage(logo, 'PNG', 14, 10, 38, 20);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text('PREFEITURA DE SANTA BRANCA', 105, 18, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
    doc.text('Secretaria Municipal de Educação', 105, 25, { align: 'center' });
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
    doc.text(titulo, 105, 40, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    info.forEach((t, i) => doc.text(t, 14, 50 + i * 6));
    return { doc, y: 52 + info.length * 6 };
}

function rodapePDF(doc) {
    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
        doc.setPage(i); doc.setFontSize(8);
        doc.text(`Emitido em ${new Date().toLocaleDateString('pt-BR')} — Página ${i}/${n}`, 105, 290, { align: 'center' });
    }
}

$('btnPDF').addEventListener('click', async () => {
    const lista = visiveis(); if (!lista.length) return;
    const nome = $('filtroProfessor').selectedOptions[0].text;
    const { ini, fim } = periodo(); const t = totaisFicha(lista);
    const { doc, y } = await novoPDF('RELATÓRIO DE AULAS EVENTUAIS',
        [...(escolaPDF() ? [`Escola: ${escolaPDF()}`] : []), `Professor Eventual: ${nome}`, `Período: ${br(ini)} a ${br(fim)}`]);
    doc.autoTable({
        startY: y, theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [102, 126, 234] },
        head: [['Data', 'Escola', 'Prof. Substituído', 'Disciplina', 'Aulas']],
        body: lista.map(l => [br(l.data), l.escola, l.ausente, l.disciplina, l.aulas])
    });
    const fy = doc.lastAutoTable.finalY + 12;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
    doc.text(`Total de aulas: ${t.aulas}`, 14, fy);
    doc.text(`Dias trabalhados: ${t.dias}`, 14, fy + 7);
    rodapePDF(doc);
    doc.save(`Relatorio_${nome.replace(/\s+/g, '_')}_${ini}_a_${fim}.pdf`);
});

$('btnCSV').addEventListener('click', () => {
    const nome = $('filtroProfessor').selectedOptions[0].text; const { ini, fim } = periodo();
    baixarCSV(`Relatorio_${nome.replace(/\s+/g, '_')}_${ini}_a_${fim}.csv`,
        ['Data', 'Escola', 'Professor Substituído', 'Disciplina', 'Aulas', 'Conferido', 'Conferido em'],
        visiveis().map(l => [br(l.data), l.escola, l.ausente, l.disciplina, l.aulas, l.pago ? 'Sim' : 'Não', dataPagto(l)]));
});

$('btnPDFRH').addEventListener('click', async () => {
    const { ini, fim } = periodo();
    const { doc, y } = await novoPDF('LISTA DE AULAS EVENTUAIS - RH', [`Período: ${br(ini)} a ${br(fim)}`]);
    doc.autoTable({
        startY: y, theme: 'grid', styles: { fontSize: 10 }, headStyles: { fillColor: [102, 126, 234] },
        head: [['Professor Eventual', 'Dias', 'Total de aulas']],
        body: resumoRH.map(r => [r.nome, r.dias, r.total_aulas]),
        columnStyles: { 1: { halign: 'center' }, 2: { halign: 'center' } }
    });
    doc.setFont('helvetica', 'bold');
    doc.text(`Total geral de aulas: ${resumoRH.reduce((a, r) => a + r.total_aulas, 0)}`, 14, doc.lastAutoTable.finalY + 12);
    rodapePDF(doc);
    doc.save(`Lista_RH_${ini}_a_${fim}.pdf`);
});

$('btnCSVRH').addEventListener('click', () => {
    const { ini, fim } = periodo();
    baixarCSV(`Lista_RH_${ini}_a_${fim}.csv`,
        ['Professor Eventual', 'Dias', 'Total de aulas', 'Conferidas', 'Pendentes'],
        resumoRH.map(r => [r.nome, r.dias, r.total_aulas, r.aulas_pagas, r.aulas_pendentes]));
});

// Depois de conferir, redesenha a tabela para mostrar o cadeado
const _marcar = window.marcar;
window.marcar = async (ids, valor, el) => { await _marcar(ids, valor, el); renderFicha(); };

// Conferido é travado: desfazer só por estorno, com motivo (fica no histórico)
window.estornar = async (ids) => {
    const motivo = prompt('Estorno de conferência. Informe o motivo (obrigatório). Ficará registrado no histórico:');
    if (motivo === null) return;
    if (!motivo.trim()) return mostrarToast('Informe o motivo do estorno.', 'error');
    const { error } = await window.supabase.rpc('rpc_estornar_pago', { p_ids: ids, p_motivo: motivo.trim() });
    if (error) return mostrarToast(error.message, 'error');
    linhas.forEach(l => { if (l.ids.some(i => ids.includes(i))) { l.pago = false; l.pago_em = null; } });
    renderFicha();
    mostrarToast('Conferência estornada e registrada no histórico.', 'warning');
};

// Nome da escola que aparece no cabeçalho do PDF (escola logada, ou a escola filtrada pelo admin)
function escolaPDF() {
    if (!isAdmin) return escolaNomeUsuario;
    return $('filtroEscola').value ? $('filtroEscola').selectedOptions[0].text : '';
}
