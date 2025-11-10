import React, { useEffect, useMemo, useState } from 'react';
import '../styles/DashboardEstoque.css';
import { Bar } from 'react-chartjs-2';
import { Chart as ChartJS, BarElement, CategoryScale, LinearScale, PointElement, Tooltip, Legend } from 'chart.js';
import { useAuth } from '../context/AuthContext';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

ChartJS.register(BarElement, CategoryScale, LinearScale, PointElement, Tooltip, Legend);

const DashboardEstoque = () => {
const [vendas, setVendas] = useState([]);
const [estoque, setEstoque] = useState([]);
const [entradas, setEntradas] = useState([]);
const [filtroVendas, setFiltroVendas] = useState('mes'); // 'dia' | 'mes' | 'ano'
const [limiarEstoque, setLimiarEstoque] = useState(50);
const [ultimaAtualizacao, setUltimaAtualizacao] = useState(null);
const { authFetch } = useAuth();
// Export options (iniciam desmarcadas)
const [expResumo, setExpResumo] = useState(false);
const [expEstoqueBaixo, setExpEstoqueBaixo] = useState(false);
const [expTopVendidos, setExpTopVendidos] = useState(false);
const [expVendasPeriodo, setExpVendasPeriodo] = useState(false);
const [expProdutosCadastrados, setExpProdutosCadastrados] = useState(false);
const [pdfInicio, setPdfInicio] = useState(() => new Date(Date.now() - 30*24*3600*1000).toISOString().slice(0,10));
const [pdfFim, setPdfFim] = useState(() => new Date().toISOString().slice(0,10));
const [expProdutosParados, setExpProdutosParados] = useState(false);
const [expVendasMensal, setExpVendasMensal] = useState(false);

useEffect(() => {
let ativo = true;

const fetchJson = async (path) => {
  const url = `http://localhost:5000${path}?t=${Date.now()}`;
  const res = await authFetch(url, { cache: 'no-store' });
  let data = null;
  try {
    data = await res.clone().json();
  } catch {
    try { await res.clone().text(); } catch {}
  }
  return { ok: res.ok, status: res.status, data };
};

const carregar = async () => {
  try {
    const [vRes, eRes, enRes] = await Promise.all([
      fetchJson('/api/vendas'),
      fetchJson('/api/produtos/estoque'),
      fetchJson('/api/entradas'),
    ]);

    if (ativo) setVendas(Array.isArray(vRes.data) ? vRes.data : []);

    if (Array.isArray(eRes.data)) {
      if (ativo) setEstoque(eRes.data);
    } else {
      // Fallback para /api/produtos
      const pRes = await fetchJson('/api/produtos');
      if (Array.isArray(pRes.data)) {
        const lista = pRes.data.map(p => ({
          ...p,
          valor_total_estoque: (Number(p.preco) || 0) * (Number(p.quantidade) || 0),
        }));
        if (ativo) setEstoque(lista);
      } else {
        if (ativo) setEstoque([]);
      }
    }

    if (Array.isArray(enRes.data)) {
      if (ativo) setEntradas(enRes.data);
    } else {
      if (ativo) setEntradas([]);
    }

    if (ativo) setUltimaAtualizacao(new Date());
  } catch (err) {
    console.error('Erro ao carregar dashboard:', err);
  }
};

carregar();
const handler = () => carregar();
window.addEventListener('atualizarDashboard', handler);
return () => {
  ativo = false;
  window.removeEventListener('atualizarDashboard', handler);
};
}, [authFetch]);

const cores = {
azul: '#4FC3F7',
verde: '#81C784',
laranja: '#FFB74D',
};
const axisColor = '#212529';
const gridColor = '#e9ecef';

// Conversor robusto para strings "1.234,56", "1234,56" ou "1234.56"
const toNumber = (val) => {
if (val === null || val === undefined) return 0;
if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
if (typeof val !== 'string') return 0;
let s = val.trim();
if (!s) return 0;
s = s.replace(/[^\d.,-]/g, '');
if (s.includes(',')) s = s.replace(/\\./g, '').replace(',', '.');
const n = Number(s);
return Number.isFinite(n) ? n : 0;
};

const windowForFilter = (tipo) => {
const now = new Date();
if (tipo === 'dia') { const past = new Date(); past.setDate(now.getDate() - 29); return past; }
if (tipo === 'mes') { const past = new Date(); past.setMonth(now.getMonth() - 11); return past; }
if (tipo === 'ano') { const past = new Date(); past.setFullYear(now.getFullYear() - 4); return past; }
return new Date(0);
};

// AGRUPAMENTO DE VENDAS (sem ternário aninhado)
const vendasAgrupadas = useMemo(() => {
const inicio = windowForFilter(filtroVendas);
const mapa = new Map();

for (const v of vendas) {
  const d = v.data_saida || v.data_venda || v.data_entrada;
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime()) || dt < inicio) continue;

  const chave = (() => {
    if (filtroVendas === 'dia') {
      return dt.toLocaleDateString('pt-BR');
    }
    if (filtroVendas === 'mes') {
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    }
    return String(dt.getFullYear());
  })();

  const total = (Number(v.quantidade) || 0) * (Number(v.valor_unitario) || 0);
  mapa.set(chave, (mapa.get(chave) || 0) + total);
}

const labels = Array.from(mapa.keys()).sort((a, b) => a.localeCompare(b));
const valores = labels.map((k) => mapa.get(k));
return { labels, valores };
}, [vendas, filtroVendas]);

const estoqueBaixo = useMemo(() => {
const limiar = Number(limiarEstoque) || 0;
const items = (estoque || []).filter((p) => (Number(p.quantidade) || 0) < limiar);
return items.slice(0, 12);
}, [estoque, limiarEstoque]);

const topVendidos = useMemo(() => {
const inicio = windowForFilter(filtroVendas);
const porProduto = new Map();
for (const v of vendas) {
const d = v.data_saida || v.data_venda || v.data_entrada;
const dt = new Date(d);
if (Number.isNaN(dt.getTime()) || dt < inicio) continue;
const nome = v.produto || 'Produto';
porProduto.set(nome, (porProduto.get(nome) || 0) + (Number(v.quantidade) || 0));
}
return Array.from(porProduto.entries())
.map(([nome, qtd]) => ({ nome, qtd }))
.sort((a, b) => b.qtd - a.qtd)
.slice(0, 10);
}, [vendas, filtroVendas]);

const totais = useMemo(() => {
const lista = Array.isArray(estoque) ? estoque : [];
const totalProdutos = lista.length;
const itensNoEstoque = lista.reduce((acc, p) => acc + toNumber(p.quantidade), 0);
const produtosZerados = lista.filter((p) => toNumber(p.quantidade) === 0).length;
const produtosMinimos = lista.filter((p) => {
const q = toNumber(p.quantidade);
return q > 0 && q < (Number(limiarEstoque) || 0);
}).length;
const valorTotalEstoque = lista.reduce((acc, p) => {
const vt = toNumber(p.valor_total_estoque);
if (vt) return acc + vt;
const preco = toNumber(p.preco);
const qtd = toNumber(p.quantidade);
return acc + (preco * qtd);
}, 0);
return { totalProdutos, itensNoEstoque, produtosZerados, produtosMinimos, valorTotalEstoque };
}, [estoque, limiarEstoque]);

// Total de vendas do mês atual (R$)
const vendasDoMes = useMemo(() => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  let total = 0;
  for (const v of vendas) {
    const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
    if (Number.isNaN(dt.getTime())) continue;
    if (dt.getFullYear() === y && dt.getMonth() === m) {
      total += (Number(v.quantidade) || 0) * (Number(v.valor_unitario) || 0);
    }
  }
  return total;
}, [vendas]);

// Produtos parados (sem venda há 60 dias e com estoque > 0)
const produtosParadosLista = useMemo(() => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 60);
  const lastSaleByName = new Map();
  for (const v of vendas) {
    const nome = v.produto || 'Produto';
    const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
    if (Number.isNaN(dt.getTime())) continue;
    const prev = lastSaleByName.get(nome);
    if (!prev || dt > prev) lastSaleByName.set(nome, dt);
  }
  const lista = Array.isArray(estoque) ? estoque : [];
  return lista.filter((p) => {
    const q = Number(p.quantidade) || 0;
    if (q <= 0) return false;
    const last = lastSaleByName.get(p.nome);
    if (!last) return true;
    return last < cutoff;
  });
}, [vendas, estoque]);

const produtosParados = useMemo(() => produtosParadosLista.length, [produtosParadosLista]);

// Evolução do estoque mensal (estimada): Entradas(R$) - Vendas(R$), cumulativo
const evolucaoMensal = useMemo(() => {
  const meses = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    meses.push({ key });
  }
  const somaEntrada = new Map();
  const somaSaida = new Map();

  for (const e of (entradas || [])) {
    const dt = new Date(e.data_entrada);
    if (Number.isNaN(dt.getTime())) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const val = (Number(e.quantidade) || 0) * (Number(e.valor_unitario) || 0);
    somaEntrada.set(key, (somaEntrada.get(key) || 0) + val);
  }

  for (const v of (vendas || [])) {
    const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
    if (Number.isNaN(dt.getTime())) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const val = (Number(v.quantidade) || 0) * (Number(v.valor_unitario) || 0);
    somaSaida.set(key, (somaSaida.get(key) || 0) + val);
  }

  const labels = meses.map(m => m.key);
  const fluxo = labels.map((k) => (somaEntrada.get(k) || 0) - (somaSaida.get(k) || 0));
  const cumul = [];
  let acc = 0;
  for (const v of fluxo) { acc += v; cumul.push(acc); }
  return { labels, cumul, fluxo };
}, [entradas, vendas]);

// Gerador de relatório em PDF (dados tabulares)
const gerarRelatorioPDF = () => {
  try {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

    doc.setFontSize(14);
    doc.text('Relatório de Estoque', 14, 16);
    doc.setFontSize(10);
    doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR', { hour12: false })}`, 14, 22);

    const valorTotalBRL = totais.valorTotalEstoque.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    doc.text(`Produtos: ${totais.totalProdutos}`, 14, 30);
    doc.text(`Itens em estoque: ${totais.itensNoEstoque}`, 60, 30);
    doc.text(`Zerados: ${totais.produtosZerados}`, 120, 30);
    doc.text(`Mínimos (< ${Number(limiarEstoque) || 0}): ${totais.produtosMinimos}`, 14, 36);
    doc.text(`Valor total do estoque: ${valorTotalBRL}`, 14, 42);

    const estoqueBaixoRows = (Array.isArray(estoque) ? estoque : [])
      .filter(p => (Number(p.quantidade) || 0) < (Number(limiarEstoque) || 0))
      .map(p => [
        p.nome,
        Number(p.quantidade) || 0,
        (Number(p.preco) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
        ((Number(p.preco) || 0) * (Number(p.quantidade) || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
      ]);

    autoTable(doc, {
      startY: 50,
      head: [['Produto', 'Quantidade', 'Preço (R$)', 'Valor total (R$)']],
      body: estoqueBaixoRows,
      styles: { fontSize: 9 },
      theme: 'striped'
    });

    doc.addPage();
    doc.setFontSize(12);
    doc.text('Top produtos vendidos (período)', 14, 16);

    const topRows = (Array.isArray(topVendidos) ? topVendidos : []).map(i => [i.nome, i.qtd]);

    autoTable(doc, {
      startY: 22,
      head: [['Produto', 'Quantidade vendida']],
      body: topRows,
      styles: { fontSize: 9 },
      theme: 'striped'
    });

    doc.save(`relatorio-estoque-${new Date().toISOString().slice(0,10)}.pdf`);
  } catch (err) {
    console.error('Erro ao gerar PDF:', err);
  }
};

// Novo gerador com seções selecionáveis
const gerarRelatorioPDF2 = () => {
  try {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    doc.setFontSize(14);
    doc.text('Relatorio de Estoque', 14, 16);
    doc.setFontSize(10);
    doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR', { hour12: false })}`, 14, 22);

    let nextY = 28;
    if (expResumo) {
      const valorTotalBRL = totais.valorTotalEstoque.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
      doc.text(`Produtos: ${totais.totalProdutos}`, 14, 30);
      doc.text(`Itens em estoque: ${totais.itensNoEstoque}`, 60, 30);
      doc.text(`Zerados: ${totais.produtosZerados}`, 120, 30);
      doc.text(`Minimos (< ${Number(limiarEstoque) || 0}): ${totais.produtosMinimos}`, 14, 36);
      doc.text(`Valor total do estoque: ${valorTotalBRL}`, 14, 42);
      nextY = 50;
    }

    if (expEstoqueBaixo) {
      const estoqueBaixoRows = (Array.isArray(estoque) ? estoque : [])
        .filter(p => (Number(p.quantidade) || 0) < (Number(limiarEstoque) || 0))
        .map(p => [
          p.nome,
          Number(p.quantidade) || 0,
          (Number(p.preco) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
          ((Number(p.preco) || 0) * (Number(p.quantidade) || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
        ]);
      if (estoqueBaixoRows.length > 0) {
        autoTable(doc, {
          startY: nextY,
          head: [['Produto', 'Quantidade', 'Preco (R$)', 'Valor total (R$)']],
          body: estoqueBaixoRows,
          styles: { fontSize: 9 },
          theme: 'striped'
        });
        nextY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY + 8 : nextY + 60;
      } else {
        doc.setFontSize(11);
        doc.text('Estoque baixo: nenhum item abaixo do limiar.', 14, nextY);
        nextY += 10;
      }
    }

    if (expTopVendidos) {
      const topRows = (Array.isArray(topVendidos) ? topVendidos : []).map(i => [i.nome, i.qtd]);
      if (nextY > 60) {
        doc.addPage();
        doc.setFontSize(12);
        doc.text('Top produtos vendidos (periodo)', 14, 16);
        autoTable(doc, {
          startY: 22,
          head: [['Produto', 'Quantidade vendida']],
          body: topRows,
          styles: { fontSize: 9 },
          theme: 'striped'
        });
      } else {
        doc.setFontSize(12);
        doc.text('Top produtos vendidos (periodo)', 14, nextY);
        autoTable(doc, {
          startY: nextY + 6,
          head: [['Produto', 'Quantidade vendida']],
          body: topRows,
          styles: { fontSize: 9 },
          theme: 'striped'
        });
      }
    }

    // Vendas por periodo (opcional)
    if (expVendasPeriodo) {
      const start = pdfInicio ? new Date(`${pdfInicio}T00:00:00`) : new Date(0);
      const end = pdfFim ? new Date(`${pdfFim}T23:59:59`) : new Date();
      const mapa = new Map();
      for (const v of (vendas || [])) {
        const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
        if (Number.isNaN(dt.getTime())) continue;
        if (dt < start || dt > end) continue;
        const key = dt.toLocaleDateString('pt-BR');
        const total = (Number(v.quantidade) || 0) * (Number(v.valor_unitario) || 0);
        mapa.set(key, (mapa.get(key) || 0) + total);
      }
      const rows = Array.from(mapa.entries())
        .map(([k, val]) => {
          const [d, m, y] = k.split('/').map(Number);
          const sortKey = new Date(y, (m || 1) - 1, d || 1).getTime();
          return { k, val, sortKey };
        })
        .sort((a, b) => a.sortKey - b.sortKey)
        .map(({ k, val }) => [k, val.toLocaleString('pt-BR', { minimumFractionDigits: 2 })]);

      if (rows.length > 0) {
        if (nextY > 60) {
          doc.addPage();
          doc.setFontSize(12);
          doc.text(`Vendas no periodo (${pdfInicio} a ${pdfFim})`, 14, 16);
          autoTable(doc, {
            startY: 22,
            head: [['Data', 'Total (R$)']],
            body: rows,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        } else {
          doc.setFontSize(12);
          doc.text(`Vendas no periodo (${pdfInicio} a ${pdfFim})`, 14, nextY);
          autoTable(doc, {
            startY: nextY + 6,
            head: [['Data', 'Total (R$)']],
            body: rows,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        }
        nextY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY + 8 : nextY + 60;
      } else {
        if (nextY > 280) { doc.addPage(); nextY = 16; }
        doc.setFontSize(11);
        doc.text(`Vendas no periodo (${pdfInicio} a ${pdfFim}): sem movimentos.`, 14, nextY);
        nextY += 10;
      }
    }

    // Vendas por mes (agregado no periodo)
    if (expVendasMensal) {
      const start = pdfInicio ? new Date(`${pdfInicio}T00:00:00`) : new Date(0);
      const end = pdfFim ? new Date(`${pdfFim}T23:59:59`) : new Date();
      const mapaMes = new Map();
      for (const v of (vendas || [])) {
        const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
        if (Number.isNaN(dt.getTime())) continue;
        if (dt < start || dt > end) continue;
        const key = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`;
        const total = (Number(v.quantidade) || 0) * (Number(v.valor_unitario) || 0);
        mapaMes.set(key, (mapaMes.get(key) || 0) + total);
      }
      const rows = Array.from(mapaMes.entries())
        .map(([k, val]) => {
          const [y, m] = k.split('-').map(Number);
          const label = `${String(m).padStart(2,'0')}/${y}`;
          const sortKey = new Date(y, (m || 1) - 1, 1).getTime();
          return { label, val, sortKey };
        })
        .sort((a, b) => a.sortKey - b.sortKey)
        .map(({ label, val }) => [label, val.toLocaleString('pt-BR', { minimumFractionDigits: 2 })]);

      if (rows.length > 0) {
        if (nextY > 60) {
          doc.addPage();
          doc.setFontSize(12);
          doc.text(`Vendas por mês (${pdfInicio} a ${pdfFim})`, 14, 16);
          autoTable(doc, {
            startY: 22,
            head: [['Mês', 'Total (R$)']],
            body: rows,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        } else {
          doc.setFontSize(12);
          doc.text(`Vendas por mês (${pdfInicio} a ${pdfFim})`, 14, nextY);
          autoTable(doc, {
            startY: nextY + 6,
            head: [['Mês', 'Total (R$)']],
            body: rows,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        }
        nextY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY + 8 : nextY + 60;
      }
    }

    // Produtos parados (60+ dias sem venda, com estoque > 0)
    if (expProdutosParados) {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 60);
      const lastSaleByName = new Map();
      for (const v of (vendas || [])) {
        const nome = v.produto || 'Produto';
        const dt = new Date(v.data_saida || v.data_venda || v.data_entrada);
        if (Number.isNaN(dt.getTime())) continue;
        const prev = lastSaleByName.get(nome);
        if (!prev || dt > prev) lastSaleByName.set(nome, dt);
      }
      const lista = (Array.isArray(estoque) ? estoque : [])
        .filter(p => (Number(p.quantidade)||0) > 0)
        .filter(p => {
          const last = lastSaleByName.get(p.nome);
          if (!last) return true;
          return last < cutoff;
        })
        .map(p => {
          const last = lastSaleByName.get(p.nome);
          const lastStr = last ? last.toLocaleDateString('pt-BR') : 'Nunca';
          const dias = last ? Math.floor((Date.now() - last.getTime())/(1000*3600*24)) : '—';
          return [p.nome, Number(p.quantidade)||0, lastStr, dias];
        })
        .sort((a,b) => (b[3]||0) - (a[3]||0));

      if (lista.length > 0) {
        if (nextY > 60) {
          doc.addPage();
          doc.setFontSize(12);
          doc.text('Produtos parados (60+ dias)', 14, 16);
          autoTable(doc, {
            startY: 22,
            head: [['Produto', 'Quantidade', 'Última venda', 'Dias sem venda']],
            body: lista,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        } else {
          doc.setFontSize(12);
          doc.text('Produtos parados (60+ dias)', 14, nextY);
          autoTable(doc, {
            startY: nextY + 6,
            head: [['Produto', 'Quantidade', 'Última venda', 'Dias sem venda']],
            body: lista,
            styles: { fontSize: 9 },
            theme: 'striped'
          });
        }
        nextY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY + 8 : nextY + 60;
      } else {
        if (nextY > 280) { doc.addPage(); nextY = 16; }
        doc.setFontSize(11);
        doc.text('Produtos parados: nenhum item com 60+ dias sem venda.', 14, nextY);
        nextY += 10;
      }
    }

    // Produtos cadastrados (opcional)
    if (expProdutosCadastrados) {
      const lista = (Array.isArray(estoque) ? estoque : [])
        .slice()
        .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || '')))
        .map(p => [
          p.nome,
          Number(p.quantidade) || 0,
          (Number(p.preco) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
          ((Number(p.preco) || 0) * (Number(p.quantidade) || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
        ]);
      if (nextY > 60) {
        doc.addPage();
        doc.setFontSize(12);
        doc.text('Produtos cadastrados', 14, 16);
        autoTable(doc, {
          startY: 22,
          head: [['Produto', 'Quantidade', 'Preco (R$)', 'Valor total (R$)']],
          body: lista,
          styles: { fontSize: 9 },
          theme: 'striped'
        });
      } else {
        doc.setFontSize(12);
        doc.text('Produtos cadastrados', 14, nextY);
        autoTable(doc, {
          startY: nextY + 6,
          head: [['Produto', 'Quantidade', 'Preco (R$)', 'Valor total (R$)']],
          body: lista,
          styles: { fontSize: 9 },
          theme: 'striped'
        });
      }
      nextY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY + 8 : nextY + 60;
    }

    doc.save(`relatorio-estoque-${new Date().toISOString().slice(0,10)}.pdf`);
  } catch (err) {
    console.error('Erro ao gerar PDF:', err);
  }
};

return (
<div className="dashboard-layout">
<div className="dashboard-content">
        <div className="d-flex align-items-center justify-content-between mb-2">
          <h2 className="h5 m-0">Indicador de atualização do estoque</h2>
          <small className="text-muted">{`🕒 Última atualização: ${ultimaAtualizacao ? new Date(ultimaAtualizacao).toLocaleString('pt-BR', { hour12: false }) : '—'}`}</small>
        </div>
        
<div id="resumo" className="summary-cards row g-3 mb-4">
<div className="col-12 col-sm-6 col-lg-3">
<div className="card text-white bg-primary h-100">
<div className="card-body">
<h6 className="card-title mb-1">Produtos Cadastrados</h6>
<div className="display-6 text-center">{totais.totalProdutos}</div>
</div>
</div>
</div>

      <div className="col-12 col-sm-6 col-lg-3">
        <div className="card text-white bg-danger h-100">
          <div className="card-body">
            <h6 className="card-title mb-1">Produtos com estoque zerado</h6>
            <div className="display-6 text-center">{totais.produtosZerados}</div>
          </div>
        </div>
      </div>

      <div className="col-12 col-sm-6 col-lg-3">
        <div className="card text-dark bg-warning h-100">
          <div className="card-body">
            <h6 className="card-title mb-1">Produtos com estoque mínimo</h6>
            <div className="display-6 text-center">{totais.produtosMinimos}</div>
            <span className="small">Menor que: {Number(limiarEstoque) || 0}</span>
          </div>
        </div>
      </div>

      <div className="col-12 col-sm-6 col-lg-3">
        <div className="card text-white bg-success h-100">
          <div className="card-body">
            <h6 className="card-title mb-1">Valor total do estoque</h6>
            <div className="display-6 text-center">
              {totais.valorTotalEstoque.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </div>
            <span className="small">{totais.itensNoEstoque} itens no estoque</span>
          </div>
        </div>
      </div>
    </div>

    <div className="row g-3 mb-4">
      <div className="col-12 col-lg-6">
        <div className="card h-100">
          <div className="card-body">
            <h6 className="card-title mb-1">Vendas do mês</h6>
            <div className="display-6 text-center">{vendasDoMes.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</div>
            <span className="small text-muted">No mês atual</span>
          </div>
        </div>
      </div>
      <div className="col-12 col-lg-6">
        <div className="card h-100">
          <div className="card-body">
            <h6 className="card-title mb-1">Produtos parados</h6>
            <div className="display-6 text-center">{produtosParados}</div>
            <span className="small text-muted">Sem venda há 60+ dias</span>
          </div>
        </div>
      </div>
    </div>

    <div className="graficos-container">
      <div id="estoque-baixo" className="grafico-barras">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Vendas por período</h3>
          <div>
            <button className={`btn btn-sm ${filtroVendas === 'dia' ? 'btn-primary' : 'btn-outline-primary'} me-2`} onClick={() => setFiltroVendas('dia')}>Dia</button>
            <button className={`btn btn-sm ${filtroVendas === 'mes' ? 'btn-primary' : 'btn-outline-primary'} me-2`} onClick={() => setFiltroVendas('mes')}>Mês</button>
            <button className={`btn btn-sm ${filtroVendas === 'ano' ? 'btn-primary' : 'btn-outline-primary'}`} onClick={() => setFiltroVendas('ano')}>Ano</button>
          </div>
        </div>
        <div className="chart-area">
          <Bar
            data={{
              labels: vendasAgrupadas.labels,
              datasets: [{ label: 'Vendas (R$)', data: vendasAgrupadas.valores, backgroundColor: cores.azul }]
            }}
            options={{
              plugins: {
                legend: { display: true, labels: { color: axisColor } },
                tooltip: {
                  callbacks: {
                    label: (ctx) => ctx.parsed.y.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                  }
                }
              },
              scales: {
                x: { ticks: { color: axisColor }, grid: { color: gridColor } },
                y: {
                  ticks: {
                    color: axisColor,
                    callback: (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                  },
                  grid: { color: gridColor }
                }
              },
              responsive: true,
              maintainAspectRatio: false
            }}
          />
        </div>
      </div>

      <div id="top-vendidos" className="grafico-barras">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0 }}>Itens com estoque baixo</h3>
          <div className="input-group input-group-sm" style={{ width: 180 }}>
            <span className="input-group-text">Limiar</span>
            <input
              type="number"
              min={0}
              value={limiarEstoque}
              onChange={(e) => setLimiarEstoque(e.target.value)}
              className="form-control"
            />
          </div>
        </div>
        <div className="chart-area">
          <Bar
            data={{
              labels: estoqueBaixo.map((p) => p.nome),
              datasets: [{ label: 'Quantidade', data: estoqueBaixo.map((p) => Number(p.quantidade) || 0), backgroundColor: cores.laranja }]
            }}
            options={{
              plugins: { legend: { display: false, labels: { color: axisColor } } },
              scales: {
                x: { ticks: { color: axisColor }, grid: { color: gridColor } },
                y: { ticks: { color: axisColor }, grid: { color: gridColor } }
              },
              indexAxis: 'y',
              responsive: true,
              maintainAspectRatio: false
            }}
          />
        </div>
      </div>

      <div className="grafico-barras">
        <h3>Top produtos vendidos (período)</h3>
        <div className="chart-area">
          <Bar
            data={{
              labels: topVendidos.map((i) => i.nome),
              datasets: [{ label: 'Quantidade', data: topVendidos.map((i) => i.qtd), backgroundColor: cores.verde }]
            }}
            options={{
              plugins: { legend: { display: false, labels: { color: axisColor } } },
              scales: {
                x: { ticks: { color: axisColor }, grid: { color: gridColor } },
                y: { ticks: { color: axisColor }, grid: { color: gridColor } }
              },
              responsive: true,
              maintainAspectRatio: false
            }}
          />
      </div>
    </div>
  </div>
  {/* Exportar relatório (organizado ao final) */}
  <div className="card mt-4">
    <div className="card-header py-2">
      <strong>Exportar relatório (PDF)</strong>
    </div>
    <div className="card-body">
      <div className="d-flex flex-wrap align-items-center export-controls" style={{ gap: 12 }}>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expResumo" checked={expResumo} onChange={(e)=>setExpResumo(e.target.checked)} />
          <label className="form-check-label" htmlFor="expResumo">Resumo</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expEstoqueBaixo" checked={expEstoqueBaixo} onChange={(e)=>setExpEstoqueBaixo(e.target.checked)} />
          <label className="form-check-label" htmlFor="expEstoqueBaixo">Estoque baixo</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expTopVendidos" checked={expTopVendidos} onChange={(e)=>setExpTopVendidos(e.target.checked)} />
          <label className="form-check-label" htmlFor="expTopVendidos">Top vendidos</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expVendasPeriodo" checked={expVendasPeriodo} onChange={(e)=>setExpVendasPeriodo(e.target.checked)} />
          <label className="form-check-label" htmlFor="expVendasPeriodo">Vendas no período (diário)</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expVendasMensal" checked={expVendasMensal} onChange={(e)=>setExpVendasMensal(e.target.checked)} />
          <label className="form-check-label" htmlFor="expVendasMensal">Vendas por mês</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expProdutosParados" checked={expProdutosParados} onChange={(e)=>setExpProdutosParados(e.target.checked)} />
          <label className="form-check-label" htmlFor="expProdutosParados">Produtos parados</label>
        </div>
        <div className="form-check form-check-inline">
          <input className="form-check-input" type="checkbox" id="expProdutosCadastrados" checked={expProdutosCadastrados} onChange={(e)=>setExpProdutosCadastrados(e.target.checked)} />
          <label className="form-check-label" htmlFor="expProdutosCadastrados">Produtos cadastrados</label>
        </div>
        <div className="input-group input-group-sm" style={{ width: 380 }}>
          <span className="input-group-text">Início</span>
          <input type="date" className="form-control form-control-sm" value={pdfInicio} onChange={(e)=>setPdfInicio(e.target.value)} />
          <span className="input-group-text">Fim</span>
          <input type="date" className="form-control form-control-sm" value={pdfFim} onChange={(e)=>setPdfFim(e.target.value)} />
        </div>
        <div className="ms-auto">
          <button className="btn btn-sm btn-primary" onClick={gerarRelatorioPDF2}>Exportar dados (PDF)</button>
        </div>
      </div>
    </div>
  </div>
</div>
</div>
);
};

export default DashboardEstoque;

