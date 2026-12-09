// relatorio.js
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const br = (s) => s ? s.split('-').reverse().join('/') : '-';
const diaSemana = (s) => new Date(s + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' });
const nomeArquivo = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_');

let isAdmin = false;
let escolaNomeUsuario = '';
let linhas = [];   // registros da ficha carregados
let resumoRH = []; // lista geral

// ===== INICIALIZAÇÃO =====
document.addEventListener('DOMContentLoaded', async () => {
    // 1) Parte da tela que não depende do banco (assim a página nunca fica "morta")
    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        $('secFicha').style.display = b.dataset.modo === 'ficha' ? 'block' : 'none';
        $('secRH').style.display = b.dataset.modo === 'rh' ? 'block' : 'none';
        if (b.dataset.modo === 'rh') gerarRH();
        else buscarSeTiverProfessor();
    }));
    montarCiclos();

    // 2) Parte que depende de login e banco
    try {
        const user = await verificarAutenticacao();
        if (!user) return;
        const perfil = await obterPerfil(user.id);
        isAdmin = perfil?.tipo === 'admin';

        $('btnVoltar').onclick = () => window.location.href = isAdmin ? 'dashboard-admin.html' : 'dashboard-escola.html';

        if (!isAdmin && perfil?.escola_id) {
            const { data: esc1 } = await window.supabase.from('escolas').select('nome').eq('id', perfil.escola_id).single();
            escolaNomeUsuario = esc1?.nome || '';
        }
        if (isAdmin) {
            $('tabRH').style.display = '';
            $('divEscola').style.display = '';
            $('btnMarcarTodos').style.display = '';
            const { data: escolas } = await window.supabase.from('escolas').select('id, nome').order('nome');
            $('filtroEscola').innerHTML += (escolas || []).map(e => `<option value="${e.id}">${esc(e.nome)}</option>`).join('');
        }

        const { data: ev, error } = await window.supabase.from('professores').select('id, nome')
            .eq('tipo_vinculo', 'eventual').eq('ativo', true).order('nome');
        if (error) throw error;
        $('filtroProfessor').innerHTML = '<option value="">Selecione...</option>' +
            (ev || []).map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');

        // Vindo do Painel do Ciclo: ?prof=ID&ini=AAAA-MM-DD&fim=AAAA-MM-DD abre a ficha já preenchida
        const qs = new URLSearchParams(window.location.search);
        if (qs.get('ini') && qs.get('fim')) {
            const v = `${qs.get('ini')}|${qs.get('fim')}`;
            if ([...$('selCiclo').options].some(o => o.value === v)) $('selCiclo').value = v;
            $('dataIni').value = qs.get('ini'); $('dataFim').value = qs.get('fim');
        }
        const pid = qs.get('prof');
        if (pid && [...$('filtroProfessor').options].some(o => o.value === pid)) {
            $('filtroProfessor').value = pid;
            buscarFicha();
        }
    } catch (e) {
        console.error(e);
        mostrarToast('Erro ao carregar a página: ' + (e.message || e), 'error');
    }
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
    sel.onchange = () => { aplicarCiclo(); buscarSeTiverProfessor(); };
    aplicarCiclo();
}
function aplicarCiclo() {
    const [i, f] = $('selCiclo').value.split('|');
    $('dataIni').value = i; $('dataFim').value = f;
}
const periodo = () => ({ ini: $('dataIni').value, fim: $('dataFim').value });

// ===== FICHA INDIVIDUAL =====
function buscarSeTiverProfessor() {
    if ($('filtroProfessor').value) buscarFicha();
}
$('btnBuscar').addEventListener('click', buscarFicha);
$('filtroProfessor').addEventListener('change', buscarSeTiverProfessor);
$('filtroEscola').addEventListener('change', buscarSeTiverProfessor);
$('dataIni').addEventListener('change', buscarSeTiverProfessor);
$('dataFim').addEventListener('change', buscarSeTiverProfessor);

async function buscarFicha() {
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
    if (error) { linhas = []; $('divResultado').style.display = 'none'; return mostrarToast(error.message, 'error'); }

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
    if (!linhas.length) {
        $('divResultado').style.display = 'none';
        return mostrarToast('Nenhum registro no período.', 'warning');
    }
    renderFicha();
}
$('filtroStatus').addEventListener('change', () => linhas.length && renderFicha());

const visiveis = () => linhas.filter(l => {
    const s = $('filtroStatus').value;
    return !s || (s === 'pago' ? l.pago : !l.pago);
});
const dataPagto = (l) => l.pago && l.pago_em ? new Date(l.pago_em).toLocaleDateString('pt-BR') : '';

// Agrupa por data: cada dia aparece UMA vez, com o total de aulas do dia
function resumoPorDia(lista) {
    const m = new Map();
    lista.forEach(l => {
        const g = m.get(l.data) || { data: l.data, aulas: 0, escolas: new Set() };
        g.aulas += l.aulas; g.escolas.add(l.escola);
        m.set(l.data, g);
    });
    return [...m.values()].sort((a, b) => a.data.localeCompare(b.data))
        .map(g => ({ data: g.data, aulas: g.aulas, escolas: [...g.escolas].join(' / ') }));
}

function renderFicha() {
    const lista = visiveis();
    $('tabelaFicha').querySelector('tbody').innerHTML = lista.map(l => {
        const idsJson = esc(JSON.stringify(l.ids));
        const colConf = l.pago
            ? `🔒 Conferido${isAdmin ? ` <button type="button" class="btn-secondary" style="padding:2px 8px;font-size:12px" onclick="estornar(${idsJson})">Estornar</button>` : ''}`
            : (isAdmin ? `<input type="checkbox" style="width:auto" onchange="marcar(${idsJson}, this.checked, this)">` : '⏳ Pendente');
        return `<tr>
            <td>${colConf}</td>
            <td>${br(l.data)}</td><td>${esc(l.escola)}</td><td>${esc(l.ausente)}</td>
            <td>${esc(l.disciplina)}</td><td>${l.aulas}</td>
            <td>${dataPagto(l)}</td>
        </tr>`;
    }).join('');

    atualizarTotais();
    $('divResultado').style.display = 'block';
}

function totaisFicha(lista) {
    const soma = (arr) => arr.reduce((a, l) => a + l.aulas, 0);
    return {
        aulas: soma(lista),
        dias: new Set(lista.map(l => l.data)).size, // dias distintos, sem repetir
        pagas: soma(lista.filter(l => l.pago)),
        pendentes: soma(lista.filter(l => !l.pago))
    };
}
function atualizarTotais() {
    const t = totaisFicha(visiveis());
    $('totais').innerHTML = `<b>Total de aulas:</b> ${t.aulas}<br>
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
    });
    renderFicha(); // redesenha para mostrar o cadeado
};

$('btnMarcarTodos').addEventListener('click', async () => {
    const ids = visiveis().filter(l => !l.pago).flatMap(l => l.ids);
    if (!ids.length) return mostrarToast('Não há registros pendentes.', 'warning');
    if (!confirm(`Marcar ${ids.length} registro(s) como conferido(s)?`)) return;
    await window.marcar(ids, true);
    mostrarToast('Registros conferidos e salvos.');
});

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

// ===== LISTA GERAL RH =====
$('btnGerarRH').addEventListener('click', gerarRH);
async function gerarRH() {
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
}

// ===== EXPORTAÇÕES =====
function baixarCSV(nome, cabecalho, rows) {
    const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cabecalho, ...rows].map(r => r.map(cel).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = nome; a.click();
    URL.revokeObjectURL(a.href);
}

// Carrega o logo (arquivo "Santa Branca Logo.png", com espaços); se não achar, o PDF sai sem logo
async function carregarLogo() {
    for (const arq of ['Santa Branca Logo.png']) {
        try {
            const r = await fetch(encodeURI(arq));
            if (!r.ok) continue;
            const b = await r.blob();
            if (!b.type.startsWith('image/')) continue;
            const url = await new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); });
            const dim = await new Promise(res => {
                const i = new Image();
                i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
                i.onerror = () => res(null);
                i.src = url;
            });
            return { url, dim, tipo: b.type.includes('png') ? 'PNG' : 'JPEG' };
        } catch { /* tenta o próximo nome */ }
    }
    return null;
}

async function novoPDF(titulo, info) {
    if (!window.jspdf) throw new Error('A biblioteca de PDF não carregou. Verifique a internet/bloqueadores e recarregue a página.');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    if (typeof doc.autoTable !== 'function') throw new Error('O plugin de tabelas do PDF não carregou. Recarregue a página.');

    const logo = await carregarLogo();
    if (logo) {
        try {
            let w = 38, h = 20;
            if (logo.dim) { const k = Math.min(38 / logo.dim.w, 20 / logo.dim.h); w = logo.dim.w * k; h = logo.dim.h * k; }
            doc.addImage(logo.url, logo.tipo, 14, 10, w, h);
        } catch (e) { console.warn('Logo ignorado:', e); }
    }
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
        doc.setPage(i); doc.setFontSize(8); doc.setFont('helvetica', 'normal');
        doc.text(`Emitido em ${new Date().toLocaleDateString('pt-BR')} - Página ${i}/${n}`, 105, 290, { align: 'center' });
    }
}

// Gera o PDF, baixa o arquivo e abre numa nova aba (pronto para imprimir). Erros aparecem na tela.
async function gerarPDF(construir) {
    let janela = null;
    try { janela = window.open('', '_blank'); } catch { /* pop-up bloqueado */ }
    try {
        const { doc, arquivo } = await construir();
        doc.save(arquivo);
        if (janela) janela.location.href = String(doc.output('bloburl'));
    } catch (e) {
        console.error(e);
        if (janela) janela.close();
        mostrarToast('Erro ao gerar PDF: ' + (e.message || e), 'error');
    }
}

// Campos de assinatura: gestor da unidade escolar e professor eventual
function assinaturasPDF(doc, y, nomeProf) {
    if (y > 245) { doc.addPage(); y = 40; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    doc.text('Data: ____ / ____ / ________', 14, y);
    const ly = y + 22;
    doc.setLineWidth(0.3);
    doc.line(14, ly, 95, ly);
    doc.line(115, ly, 196, ly);
    doc.setFont('helvetica', 'bold');
    doc.text('Gestor da Unidade Escolar', 54.5, ly + 5, { align: 'center' });
    doc.text('Professor Eventual', 155.5, ly + 5, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text('(assinatura e carimbo)', 54.5, ly + 10, { align: 'center' });
    doc.text(nomeProf, 155.5, ly + 10, { align: 'center', maxWidth: 80 });
}

// ---------- RELATÓRIO 1: DIAS TRABALHADOS (pontuação) ----------
// Só data, dia da semana e unidade escolar. Sem aulas e sem professor substituído.
// Usa TODOS os registros do período (ignora o filtro de situação), para a contagem de dias ficar completa.
$('btnPDFDias').addEventListener('click', () => {
    if (!linhas.length) return mostrarToast('Faça a busca antes de gerar o relatório.', 'warning');
    gerarPDF(async () => {
        const nome = $('filtroProfessor').selectedOptions[0].text;
        const { ini, fim } = periodo();
        const dias = resumoPorDia(linhas); // cada data aparece uma única vez
        const escola = escolaPDF();
        const { doc, y } = await novoPDF('RELATÓRIO DE DIAS TRABALHADOS - PROFESSOR EVENTUAL',
            [...(escola ? [`Escola: ${escola}`] : []), `Professor Eventual: ${nome}`, `Período: ${br(ini)} a ${br(fim)}`]);

        doc.autoTable({
            startY: y, theme: 'grid', styles: { fontSize: 10 }, headStyles: { fillColor: [102, 126, 234] },
            head: [['Data', 'Dia da semana', 'Unidade Escolar']],
            body: dias.map(d => [br(d.data), diaSemana(d.data), d.escolas]),
            columnStyles: { 0: { cellWidth: 30, halign: 'center' }, 1: { cellWidth: 40 } }
        });

        let fy = doc.lastAutoTable.finalY + 12;
        if (fy > 275) { doc.addPage(); fy = 20; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
        doc.text(`Total de dias trabalhados: ${dias.length}`, 14, fy);
        assinaturasPDF(doc, fy + 18, nome);

        rodapePDF(doc);
        return { doc, arquivo: `Dias_Trabalhados_${nomeArquivo(nome)}_${ini}_a_${fim}.pdf` };
    });
});

// ---------- RELATÓRIO 2: AULAS EVENTUAIS DO PERÍODO (pagamento) ----------
// Detalha as aulas dadas no período de apuração. Respeita o filtro de situação (Todos/Pendentes/Conferidos).
$('btnPDFAulas').addEventListener('click', () => {
    const lista = visiveis();
    if (!lista.length) return mostrarToast('Faça a busca antes de gerar o relatório.', 'warning');
    gerarPDF(async () => {
        const nome = $('filtroProfessor').selectedOptions[0].text;
        const { ini, fim } = periodo();
        const t = totaisFicha(lista);
        const escola = escolaPDF();
        const { doc, y } = await novoPDF('RELATÓRIO DE AULAS EVENTUAIS - PERÍODO DE APURAÇÃO',
            [...(escola ? [`Escola: ${escola}`] : []), `Professor Eventual: ${nome}`, `Período de apuração: ${br(ini)} a ${br(fim)}`]);

        doc.autoTable({
            startY: y, theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: [102, 126, 234] },
            head: [['Data', 'Escola', 'Prof. Substituído', 'Disciplina', 'Aulas']],
            body: lista.map(l => [br(l.data), l.escola, l.ausente, l.disciplina, l.aulas]),
            columnStyles: { 0: { cellWidth: 24 }, 4: { cellWidth: 16, halign: 'center' } }
        });

        let fy = doc.lastAutoTable.finalY + 12;
        if (fy > 275) { doc.addPage(); fy = 20; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
        doc.text(`Total de aulas no período: ${t.aulas}`, 14, fy);
        assinaturasPDF(doc, fy + 18, nome);

        rodapePDF(doc);
        return { doc, arquivo: `Aulas_Periodo_${nomeArquivo(nome)}_${ini}_a_${fim}.pdf` };
    });
});

$('btnCSV').addEventListener('click', () => {
    if (!linhas.length) return mostrarToast('Faça a busca antes de exportar.', 'warning');
    const nome = $('filtroProfessor').selectedOptions[0].text; const { ini, fim } = periodo();
    baixarCSV(`Ficha_${nomeArquivo(nome)}_${ini}_a_${fim}.csv`,
        ['Data', 'Escola', 'Professor Substituído', 'Disciplina', 'Aulas', 'Conferido', 'Conferido em'],
        visiveis().map(l => [br(l.data), l.escola, l.ausente, l.disciplina, l.aulas, l.pago ? 'Sim' : 'Não', dataPagto(l)]));
});

$('btnPDFRH').addEventListener('click', () => {
    if (!resumoRH.length) return mostrarToast('Gere a lista antes.', 'warning');
    gerarPDF(async () => {
        const { ini, fim } = periodo();
        const { doc, y } = await novoPDF('QUANTIDADE DE AULAS DADAS POR PROFESSOR EVENTUAL', [`Período: ${br(ini)} a ${br(fim)}`]);
        // Apenas o nome do professor e a quantidade de aulas dadas no período
        doc.autoTable({
            startY: y, theme: 'grid', styles: { fontSize: 10 }, headStyles: { fillColor: [102, 126, 234] },
            head: [['Professor Eventual', 'Aulas dadas no período']],
            body: resumoRH.map(r => [r.nome, r.total_aulas]),
            columnStyles: { 1: { halign: 'center', cellWidth: 50 } }
        });
        rodapePDF(doc);
        return { doc, arquivo: `Lista_RH_${ini}_a_${fim}.pdf` };
    });
});

$('btnCSVRH').addEventListener('click', () => {
    if (!resumoRH.length) return mostrarToast('Gere a lista antes.', 'warning');
    const { ini, fim } = periodo();
    baixarCSV(`Lista_RH_${ini}_a_${fim}.csv`,
        ['Professor Eventual', 'Dias', 'Total de aulas', 'Conferidas', 'Pendentes'],
        resumoRH.map(r => [r.nome, r.dias, r.total_aulas, r.aulas_pagas, r.aulas_pendentes]));
});

// Nome da escola que aparece no cabeçalho do PDF (escola logada, ou a escola filtrada pelo admin)
function escolaPDF() {
    if (!isAdmin) return escolaNomeUsuario;
    return $('filtroEscola').value ? $('filtroEscola').selectedOptions[0].text : '';
}
