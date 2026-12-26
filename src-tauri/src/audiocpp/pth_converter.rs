use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use zip::ZipArchive;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TensorDtype {
    F32,
    F16,
    BF16,
    F64,
    I32,
    I64,
    I16,
    I8,
    U8,
    Bool,
}

impl TensorDtype {
    fn from_storage_name(name: &str) -> Option<Self> {
        match name {
            "FloatStorage" => Some(Self::F32),
            "HalfStorage" => Some(Self::F16),
            "BFloat16Storage" => Some(Self::BF16),
            "DoubleStorage" => Some(Self::F64),
            "IntStorage" => Some(Self::I32),
            "LongStorage" => Some(Self::I64),
            "ShortStorage" => Some(Self::I16),
            "CharStorage" => Some(Self::I8),
            "ByteStorage" => Some(Self::U8),
            "BoolStorage" => Some(Self::Bool),
            _ => None,
        }
    }

    fn safetensors_name(self) -> &'static str {
        match self {
            Self::F32 => "F32",
            Self::F16 => "F16",
            Self::BF16 => "BF16",
            Self::F64 => "F64",
            Self::I32 => "I32",
            Self::I64 => "I64",
            Self::I16 => "I16",
            Self::I8 => "I8",
            Self::U8 => "U8",
            Self::Bool => "BOOL",
        }
    }

    fn byte_size(self) -> usize {
        match self {
            Self::F32 | Self::I32 => 4,
            Self::F16 | Self::BF16 | Self::I16 => 2,
            Self::F64 | Self::I64 => 8,
            Self::I8 | Self::U8 | Self::Bool => 1,
        }
    }
}

#[derive(Debug, Clone)]
struct StorageRef {
    dtype: TensorDtype,
    key: String,
}

#[derive(Debug, Clone)]
struct PthTensorMeta {
    storage: StorageRef,
    storage_offset_elems: usize,
    shape: Vec<usize>,
    strides: Vec<usize>,
}

#[allow(dead_code)]
#[derive(Debug, Clone)]
enum PickleValue {
    None,
    Bool(bool),
    Int(i64),
    Float(f64),
    String(String),
    Bytes(Vec<u8>),
    Tuple(Vec<PickleValue>),
    List(Vec<PickleValue>),
    Dict(Vec<(PickleValue, PickleValue)>),
    Global(String, String),
    Storage(StorageRef),
    Tensor(PthTensorMeta),
    IgnoredObject,
    Mark,
}

impl PickleValue {
    fn as_int(&self) -> Option<i64> {
        match self {
            Self::Int(v) => Some(*v),
            Self::Bool(b) => Some(i64::from(*b)),
            _ => None,
        }
    }

    fn as_usize_vec(&self) -> Option<Vec<usize>> {
        let items = match self {
            Self::Tuple(v) | Self::List(v) => v,
            _ => return None,
        };
        items
            .iter()
            .map(|item| item.as_int().and_then(|v| usize::try_from(v).ok()))
            .collect()
    }
}

struct PickleVm<'a> {
    data: &'a [u8],
    pos: usize,
    stack: Vec<PickleValue>,
    memo: HashMap<u32, PickleValue>,
    next_memo_id: u32,
}

impl<'a> PickleVm<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self {
            data,
            pos: 0,
            stack: Vec::new(),
            memo: HashMap::new(),
            next_memo_id: 0,
        }
    }

    fn read_u8(&mut self) -> Result<u8, String> {
        let b = *self
            .data
            .get(self.pos)
            .ok_or_else(|| format!("Unexpected EOF in pickle stream at offset {}", self.pos))?;
        self.pos += 1;
        Ok(b)
    }

    fn read_exact(&mut self, len: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(len)
            .ok_or_else(|| "Pickle length overflow".to_string())?;
        if end > self.data.len() {
            return Err(format!(
                "Unexpected EOF reading {len} bytes from pickle at offset {}",
                self.pos
            ));
        }
        let slice = &self.data[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    fn read_u16_le(&mut self) -> Result<u16, String> {
        let b = self.read_exact(2)?;
        Ok(u16::from_le_bytes([b[0], b[1]]))
    }

    fn read_u32_le(&mut self) -> Result<u32, String> {
        let b = self.read_exact(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_i32_le(&mut self) -> Result<i32, String> {
        let b = self.read_exact(4)?;
        Ok(i32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_u64_le(&mut self) -> Result<u64, String> {
        let b = self.read_exact(8)?;
        Ok(u64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_line_utf8(&mut self) -> Result<String, String> {
        let start = self.pos;
        while self.pos < self.data.len() && self.data[self.pos] != b'\n' {
            self.pos += 1;
        }
        if self.pos >= self.data.len() {
            return Err(format!(
                "Unterminated pickle line starting at offset {start}"
            ));
        }
        let line = std::str::from_utf8(&self.data[start..self.pos])
            .map_err(|e| format!("Invalid UTF-8 in pickle line: {e}"))?
            .trim_end_matches('\r')
            .to_string();
        self.pos += 1;
        Ok(line)
    }

    fn pop(&mut self) -> Result<PickleValue, String> {
        self.stack
            .pop()
            .ok_or_else(|| format!("Pickle stack underflow near offset {}", self.pos))
    }

    fn pop_to_mark(&mut self) -> Result<Vec<PickleValue>, String> {
        let mut items = Vec::new();
        while let Some(top) = self.stack.pop() {
            if matches!(top, PickleValue::Mark) {
                items.reverse();
                return Ok(items);
            }
            items.push(top);
        }
        Err(format!(
            "Missing MARK on pickle stack near offset {}",
            self.pos
        ))
    }

    fn run(mut self) -> Result<PickleValue, String> {
        while self.pos < self.data.len() {
            let op = self.read_u8()?;
            match op {
                0x80 => {
                    // PROTO
                    let _version = self.read_u8()?;
                }
                0x95 => {
                    // FRAME
                    let _len = self.read_u64_le()?;
                }
                b'(' => self.stack.push(PickleValue::Mark),
                b'.' => {
                    return self
                        .stack
                        .pop()
                        .ok_or_else(|| "Empty stack at STOP opcode".to_string());
                }
                b']' => self.stack.push(PickleValue::List(Vec::new())),
                b'}' => self.stack.push(PickleValue::Dict(Vec::new())),
                b')' => self.stack.push(PickleValue::Tuple(Vec::new())),
                b'N' => self.stack.push(PickleValue::None),
                0x88 => self.stack.push(PickleValue::Bool(true)),
                0x89 => self.stack.push(PickleValue::Bool(false)),
                b'K' => {
                    let v = self.read_u8()?;
                    self.stack.push(PickleValue::Int(i64::from(v)));
                }
                b'M' => {
                    let v = self.read_u16_le()?;
                    self.stack.push(PickleValue::Int(i64::from(v)));
                }
                b'J' => {
                    let v = self.read_i32_le()?;
                    self.stack.push(PickleValue::Int(i64::from(v)));
                }
                0x8a => {
                    // LONG1
                    let len = usize::from(self.read_u8()?);
                    let bytes = self.read_exact(len)?;
                    self.stack.push(PickleValue::Int(decode_signed_le(bytes)));
                }
                0x8b => {
                    // LONG4
                    let len = usize::try_from(self.read_u32_le()?)
                        .map_err(|_| "LONG4 length overflow".to_string())?;
                    let bytes = self.read_exact(len)?;
                    self.stack.push(PickleValue::Int(decode_signed_le(bytes)));
                }
                b'G' => {
                    // BINFLOAT
                    let b = self.read_exact(8)?;
                    let v = f64::from_be_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
                    self.stack.push(PickleValue::Float(v));
                }
                b'X' | b'T' => {
                    // BINUNICODE / BINSTRING
                    let len = usize::try_from(self.read_u32_le()?)
                        .map_err(|_| "String length overflow".to_string())?;
                    let bytes = self.read_exact(len)?;
                    let s = String::from_utf8_lossy(bytes).into_owned();
                    self.stack.push(PickleValue::String(s));
                }
                0x8c | b'U' => {
                    // SHORT_BINUNICODE / SHORT_BINSTRING
                    let len = usize::from(self.read_u8()?);
                    let bytes = self.read_exact(len)?;
                    let s = String::from_utf8_lossy(bytes).into_owned();
                    self.stack.push(PickleValue::String(s));
                }
                0x8d | 0x8e => {
                    // BINUNICODE8 / BINBYTES8
                    let len_u64 = self.read_u64_le()?;
                    let len = usize::try_from(len_u64)
                        .map_err(|_| "64-bit string/bytes length overflow".to_string())?;
                    let bytes = self.read_exact(len)?;
                    if op == 0x8d {
                        self.stack.push(PickleValue::String(
                            String::from_utf8_lossy(bytes).into_owned(),
                        ));
                    } else {
                        self.stack.push(PickleValue::Bytes(bytes.to_vec()));
                    }
                }
                b'B' => {
                    // BINBYTES
                    let len = usize::try_from(self.read_u32_le()?)
                        .map_err(|_| "BINBYTES length overflow".to_string())?;
                    let bytes = self.read_exact(len)?.to_vec();
                    self.stack.push(PickleValue::Bytes(bytes));
                }
                b'C' => {
                    // SHORT_BINBYTES
                    let len = usize::from(self.read_u8()?);
                    let bytes = self.read_exact(len)?.to_vec();
                    self.stack.push(PickleValue::Bytes(bytes));
                }
                b'c' => {
                    // GLOBAL
                    let module = self.read_line_utf8()?;
                    let name = self.read_line_utf8()?;
                    self.stack.push(PickleValue::Global(module, name));
                }
                0x93 => {
                    // STACK_GLOBAL
                    let name = match self.pop()? {
                        PickleValue::String(s) => s,
                        other => format!("{other:?}"),
                    };
                    let module = match self.pop()? {
                        PickleValue::String(s) => s,
                        other => format!("{other:?}"),
                    };
                    self.stack.push(PickleValue::Global(module, name));
                }
                0x85 => {
                    // TUPLE1
                    let a = self.pop()?;
                    self.stack.push(PickleValue::Tuple(vec![a]));
                }
                0x86 => {
                    // TUPLE2
                    let b = self.pop()?;
                    let a = self.pop()?;
                    self.stack.push(PickleValue::Tuple(vec![a, b]));
                }
                0x87 => {
                    // TUPLE3
                    let c = self.pop()?;
                    let b = self.pop()?;
                    let a = self.pop()?;
                    self.stack.push(PickleValue::Tuple(vec![a, b, c]));
                }
                b't' => {
                    // TUPLE
                    let items = self.pop_to_mark()?;
                    self.stack.push(PickleValue::Tuple(items));
                }
                b'l' => {
                    // LIST
                    let items = self.pop_to_mark()?;
                    self.stack.push(PickleValue::List(items));
                }
                b'd' => {
                    // DICT
                    let items = self.pop_to_mark()?;
                    let mut pairs = Vec::with_capacity(items.len() / 2);
                    let mut iter = items.into_iter();
                    while let (Some(k), Some(v)) = (iter.next(), iter.next()) {
                        pairs.push((k, v));
                    }
                    self.stack.push(PickleValue::Dict(pairs));
                }
                b'a' => {
                    // APPEND
                    let val = self.pop()?;
                    let target = self.stack.last_mut().ok_or("APPEND stack empty")?;
                    if let PickleValue::List(list) = target {
                        list.push(val);
                    }
                }
                b'e' => {
                    // APPENDS
                    let items = self.pop_to_mark()?;
                    let target = self.stack.last_mut().ok_or("APPENDS stack empty")?;
                    if let PickleValue::List(list) = target {
                        list.extend(items);
                    }
                }
                b's' => {
                    // SETITEM
                    let val = self.pop()?;
                    let key = self.pop()?;
                    let target = self.stack.last_mut().ok_or("SETITEM stack empty")?;
                    if let PickleValue::Dict(dict) = target {
                        dict.push((key, val));
                    }
                }
                b'u' => {
                    // SETITEMS
                    let items = self.pop_to_mark()?;
                    let target = self.stack.last_mut().ok_or("SETITEMS stack empty")?;
                    if let PickleValue::Dict(dict) = target {
                        let mut iter = items.into_iter();
                        while let (Some(k), Some(v)) = (iter.next(), iter.next()) {
                            dict.push((k, v));
                        }
                    }
                }
                b'q' => {
                    // BINPUT
                    let idx = u32::from(self.read_u8()?);
                    if let Some(top) = self.stack.last() {
                        self.memo.insert(idx, top.clone());
                    }
                }
                b'r' => {
                    // LONG_BINPUT
                    let idx = self.read_u32_le()?;
                    if let Some(top) = self.stack.last() {
                        self.memo.insert(idx, top.clone());
                    }
                }
                0x94 => {
                    // MEMOIZE
                    if let Some(top) = self.stack.last() {
                        self.memo.insert(self.next_memo_id, top.clone());
                        self.next_memo_id += 1;
                    }
                }
                b'h' => {
                    // BINGET
                    let idx = u32::from(self.read_u8()?);
                    let val = self
                        .memo
                        .get(&idx)
                        .cloned()
                        .ok_or_else(|| format!("Missing pickle memo id {idx}"))?;
                    self.stack.push(val);
                }
                b'j' => {
                    // LONG_BINGET
                    let idx = self.read_u32_le()?;
                    let val = self
                        .memo
                        .get(&idx)
                        .cloned()
                        .ok_or_else(|| format!("Missing pickle memo id {idx}"))?;
                    self.stack.push(val);
                }
                b'Q' => {
                    // BINPERSID
                    let pid = self.pop()?;
                    let storage = parse_persistent_storage_id(&pid)?;
                    self.stack.push(PickleValue::Storage(storage));
                }
                b'R' | 0x81 => {
                    // REDUCE / NEWOBJ
                    let args = self.pop()?;
                    let callable = self.pop()?;
                    let result = eval_reduce(&callable, &args)?;
                    self.stack.push(result);
                }
                0x92 => {
                    // NEWOBJ_EX (cls, args, kwargs)
                    let _kwargs = self.pop()?;
                    let args = self.pop()?;
                    let cls = self.pop()?;
                    let result = eval_reduce(&cls, &args)?;
                    self.stack.push(result);
                }
                b'b' => {
                    // BUILD (mutate state of top object)
                    let state = self.pop()?;
                    if let Some(PickleValue::Dict(dict)) = self.stack.last_mut()
                        && let PickleValue::Dict(extra) = state
                    {
                        dict.extend(extra);
                    }
                }
                0x99 => {
                    // FROZENSET
                    let items = self.pop_to_mark()?;
                    self.stack.push(PickleValue::List(items));
                }
                other => {
                    return Err(format!(
                        "Unsupported pickle opcode 0x{other:02x} at offset {}",
                        self.pos.saturating_sub(1)
                    ));
                }
            }
        }
        Err("Pickle stream ended without STOP opcode".to_string())
    }
}

fn decode_signed_le(bytes: &[u8]) -> i64 {
    if bytes.is_empty() {
        return 0;
    }
    let sign = (bytes[bytes.len() - 1] & 0x80) != 0;
    let mut buf = [if sign { 0xff } else { 0x00 }; 8];
    let copy_len = bytes.len().min(8);
    buf[..copy_len].copy_from_slice(&bytes[..copy_len]);
    i64::from_le_bytes(buf)
}

fn parse_persistent_storage_id(pid: &PickleValue) -> Result<StorageRef, String> {
    let items = match pid {
        PickleValue::Tuple(v) => v,
        _ => return Err(format!("Unexpected persistent storage descriptor: {pid:?}")),
    };
    if items.len() < 4 {
        return Err(format!("Incomplete persistent storage tuple: {pid:?}"));
    }
    match &items[0] {
        PickleValue::String(kind) if kind == "storage" => {}
        other => return Err(format!("Unsupported persistent storage kind: {other:?}")),
    }
    let dtype = match &items[1] {
        PickleValue::Global(_, name) => TensorDtype::from_storage_name(name)
            .ok_or_else(|| format!("Unsupported PyTorch tensor storage type '{name}'"))?,
        other => return Err(format!("Expected storage class global, got {other:?}")),
    };
    let key = match &items[2] {
        PickleValue::String(s) => s.clone(),
        PickleValue::Int(i) => i.to_string(),
        other => return Err(format!("Expected storage archive key, got {other:?}")),
    };
    Ok(StorageRef { dtype, key })
}

fn eval_reduce(callable: &PickleValue, args: &PickleValue) -> Result<PickleValue, String> {
    let (module, name) = match callable {
        PickleValue::Global(m, n) => (m.as_str(), n.as_str()),
        _ => return Ok(PickleValue::IgnoredObject),
    };

    if module == "collections" && name == "OrderedDict" {
        if let PickleValue::Tuple(arg_items) = args
            && let Some(PickleValue::List(pairs)) = arg_items.first()
        {
            let mut dict = Vec::with_capacity(pairs.len());
            for item in pairs {
                if let PickleValue::Tuple(kv) = item
                    && kv.len() == 2
                {
                    dict.push((kv[0].clone(), kv[1].clone()));
                }
            }
            return Ok(PickleValue::Dict(dict));
        }
        return Ok(PickleValue::Dict(Vec::new()));
    }

    if module == "torch._utils"
        && matches!(
            name,
            "_rebuild_tensor_v2" | "_rebuild_tensor" | "_rebuild_tensor_v3"
        )
    {
        let arg_items = match args {
            PickleValue::Tuple(v) => v,
            _ => return Err(format!("Expected tuple args for {name}")),
        };
        if arg_items.len() < 4 {
            return Err(format!("Too few args for {name}: {}", arg_items.len()));
        }
        let storage = match &arg_items[0] {
            PickleValue::Storage(s) => s.clone(),
            other => {
                return Err(format!(
                    "Expected StorageRef as first arg to {name}, got {other:?}"
                ));
            }
        };
        let storage_offset_elems = arg_items[1]
            .as_int()
            .and_then(|v| usize::try_from(v).ok())
            .ok_or_else(|| format!("Invalid storage_offset in {name}"))?;
        let shape = arg_items[2]
            .as_usize_vec()
            .ok_or_else(|| format!("Invalid tensor shape in {name}"))?;
        let strides = arg_items[3]
            .as_usize_vec()
            .ok_or_else(|| format!("Invalid tensor strides in {name}"))?;

        return Ok(PickleValue::Tensor(PthTensorMeta {
            storage,
            storage_offset_elems,
            shape,
            strides,
        }));
    }

    if module == "codecs" && name == "encode" {
        return Ok(PickleValue::IgnoredObject);
    }

    Ok(PickleValue::IgnoredObject)
}

fn collect_tensors_from_value(
    value: &PickleValue,
    out: &mut Vec<(String, PthTensorMeta)>,
) -> Result<(), String> {
    let PickleValue::Dict(entries) = value else {
        return Err("PyTorch checkpoint root is not a dictionary".to_string());
    };

    if let Some((_, PickleValue::Dict(state_entries))) = entries
        .iter()
        .find(|(k, _)| matches!(k, PickleValue::String(s) if s == "state_dict"))
    {
        extract_tensor_dict(state_entries, out);
        if !out.is_empty() {
            return Ok(());
        }
    }

    extract_tensor_dict(entries, out);
    if out.is_empty() {
        return Err("No tensors found inside PyTorch checkpoint".to_string());
    }
    Ok(())
}

fn extract_tensor_dict(
    entries: &[(PickleValue, PickleValue)],
    out: &mut Vec<(String, PthTensorMeta)>,
) {
    for (k, v) in entries {
        if let (PickleValue::String(name), PickleValue::Tensor(meta)) = (k, v) {
            out.push((name.clone(), meta.clone()));
        }
    }
}

fn is_standard_contiguous(shape: &[usize], strides: &[usize]) -> bool {
    if shape.len() != strides.len() {
        return false;
    }
    let mut expected = 1usize;
    for (&dim, &stride) in shape.iter().zip(strides.iter()).rev() {
        if dim > 1 && stride != expected {
            return false;
        }
        expected = expected.saturating_mul(dim.max(1));
    }
    true
}

fn copy_tensor_bytes(
    storage_bytes: &[u8],
    meta: &PthTensorMeta,
    big_endian_source: bool,
) -> Result<Vec<u8>, String> {
    let elem_size = meta.storage.dtype.byte_size();
    let total_elems: usize = meta.shape.iter().copied().product::<usize>();
    let offset_bytes = meta
        .storage_offset_elems
        .checked_mul(elem_size)
        .ok_or_else(|| "Tensor byte offset overflow".to_string())?;

    let mut out = if is_standard_contiguous(&meta.shape, &meta.strides) {
        let byte_len = total_elems
            .checked_mul(elem_size)
            .ok_or_else(|| "Tensor byte length overflow".to_string())?;
        let end = offset_bytes
            .checked_add(byte_len)
            .ok_or_else(|| "Tensor storage end overflow".to_string())?;
        if end > storage_bytes.len() {
            return Err(format!(
                "Storage '{}' too short: need {} bytes, found {}",
                meta.storage.key,
                end,
                storage_bytes.len()
            ));
        }
        storage_bytes[offset_bytes..end].to_vec()
    } else {
        if meta.shape.len() != meta.strides.len() {
            return Err("Tensor shape/stride rank mismatch".to_string());
        }
        let mut buf = vec![0u8; total_elems * elem_size];
        let rank = meta.shape.len();
        if rank == 0 {
            let end = offset_bytes + elem_size;
            if end > storage_bytes.len() {
                return Err(format!(
                    "Storage '{}' too short for scalar",
                    meta.storage.key
                ));
            }
            buf.copy_from_slice(&storage_bytes[offset_bytes..end]);
        } else {
            let mut coords = vec![0usize; rank];
            for out_idx in 0..total_elems {
                let mut src_elem = meta.storage_offset_elems;
                for (coord, stride) in coords.iter().zip(meta.strides.iter()) {
                    src_elem = src_elem.saturating_add(coord.saturating_mul(*stride));
                }
                let src_start = src_elem * elem_size;
                let src_end = src_start + elem_size;
                if src_end > storage_bytes.len() {
                    return Err(format!(
                        "Strided tensor index out of bounds for storage '{}'",
                        meta.storage.key
                    ));
                }
                let dst_start = out_idx * elem_size;
                buf[dst_start..dst_start + elem_size]
                    .copy_from_slice(&storage_bytes[src_start..src_end]);

                for d in (0..rank).rev() {
                    coords[d] += 1;
                    if coords[d] < meta.shape[d] {
                        break;
                    }
                    coords[d] = 0;
                }
            }
        }
        buf
    };

    if big_endian_source && elem_size > 1 {
        for chunk in out.chunks_exact_mut(elem_size) {
            chunk.reverse();
        }
    }

    Ok(out)
}

#[derive(Serialize)]
struct SafetensorEntryHeader<'a> {
    dtype: &'a str,
    shape: &'a [usize],
    data_offsets: [usize; 2],
}

fn find_pth_zip_prefix<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
) -> Result<(String, String), String> {
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed reading PyTorch zip entry: {e}"))?;
        let name = entry
            .name()
            .map_err(|e| format!("Failed reading PyTorch zip entry name: {e}"))?
            .into_owned();
        if name == "data.pkl" {
            return Ok((String::new(), name));
        }
        if let Some(prefix) = name.strip_suffix("/data.pkl") {
            return Ok((format!("{prefix}/"), name));
        }
    }
    Err("Could not locate data.pkl inside PyTorch zip archive".to_string())
}

pub fn convert_pth_to_safetensors(
    pth_path: &Path,
    safetensors_path: &Path,
) -> Result<PathBuf, String> {
    let file = File::open(pth_path).map_err(|e| {
        format!(
            "Failed opening PyTorch checkpoint {}: {e}",
            pth_path.display()
        )
    })?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("Invalid PyTorch zip checkpoint {}: {e}", pth_path.display()))?;

    let (prefix, pkl_name) = find_pth_zip_prefix(&mut archive)?;

    let mut pkl_bytes = Vec::new();
    {
        let mut pkl_entry = archive
            .by_name(&pkl_name)
            .map_err(|e| format!("Failed reading {pkl_name}: {e}"))?;
        pkl_entry
            .read_to_end(&mut pkl_bytes)
            .map_err(|e| format!("Failed reading pickle bytes from {pkl_name}: {e}"))?;
    }

    let big_endian_source = if let Ok(mut bo_entry) = archive.by_name(&format!("{prefix}byteorder"))
    {
        let mut bo = String::new();
        let _ = bo_entry.read_to_string(&mut bo);
        bo.trim() == "big"
    } else {
        false
    };

    let root = PickleVm::new(&pkl_bytes).run()?;
    let mut tensors = Vec::new();
    collect_tensors_from_value(&root, &mut tensors)?;
    tensors.sort_by(|a, b| a.0.cmp(&b.0));

    let mut storage_cache: HashMap<String, Vec<u8>> = HashMap::new();
    let mut data_buffer = Vec::new();
    let mut header_map = serde_json::Map::new();

    for (name, meta) in &tensors {
        if !storage_cache.contains_key(&meta.storage.key) {
            let entry_name = format!("{prefix}data/{}", meta.storage.key);
            let mut storage_entry = archive.by_name(&entry_name).map_err(|e| {
                format!(
                    "Missing storage blob '{entry_name}' for tensor '{name}' in {}: {e}",
                    pth_path.display()
                )
            })?;
            let mut raw = Vec::new();
            storage_entry
                .read_to_end(&mut raw)
                .map_err(|e| format!("Failed reading storage blob '{entry_name}': {e}"))?;
            storage_cache.insert(meta.storage.key.clone(), raw);
        }

        let storage_bytes = &storage_cache[&meta.storage.key];
        let tensor_bytes = copy_tensor_bytes(storage_bytes, meta, big_endian_source)?;
        let start = data_buffer.len();
        let end = start + tensor_bytes.len();
        data_buffer.extend_from_slice(&tensor_bytes);

        let entry_json = serde_json::to_value(SafetensorEntryHeader {
            dtype: meta.storage.dtype.safetensors_name(),
            shape: &meta.shape,
            data_offsets: [start, end],
        })
        .map_err(|e| format!("Failed serializing safetensors metadata: {e}"))?;
        header_map.insert(name.clone(), entry_json);
    }

    let mut header_bytes = serde_json::to_vec(&serde_json::Value::Object(header_map))
        .map_err(|e| format!("Failed serializing safetensors header: {e}"))?;
    let rem = header_bytes.len() % 8;
    if rem != 0 {
        header_bytes.resize(header_bytes.len() + (8 - rem), b' ');
    }

    if let Some(parent) = safetensors_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating directory {}: {e}", parent.display()))?;
    }
    let tmp_path = safetensors_path.with_extension("safetensors.tmp");
    {
        let mut out = File::create(&tmp_path).map_err(|e| {
            format!(
                "Failed creating temporary safetensors file {}: {e}",
                tmp_path.display()
            )
        })?;
        let header_len = u64::try_from(header_bytes.len())
            .map_err(|_| "Safetensors header length overflow".to_string())?;
        out.write_all(&header_len.to_le_bytes())
            .and_then(|_| out.write_all(&header_bytes))
            .and_then(|_| out.write_all(&data_buffer))
            .and_then(|_| out.flush())
            .map_err(|e| {
                format!(
                    "Failed writing safetensors file {}: {e}",
                    tmp_path.display()
                )
            })?;
    }
    if safetensors_path.exists() {
        let _ = fs::remove_file(safetensors_path);
    }
    fs::rename(&tmp_path, safetensors_path).map_err(|e| {
        format!(
            "Failed finalizing safetensors file {}: {e}",
            safetensors_path.display()
        )
    })?;

    Ok(safetensors_path.to_path_buf())
}

/// Ensures `<safetensors_filename>` exists in `model_dir` by converting PyTorch `<pth_filename>`
/// in pure Rust when needed.
pub fn ensure_safetensors_from_pth(
    model_dir: &Path,
    pth_filename: &str,
    safetensors_filename: &str,
    label: &str,
) -> Result<PathBuf, String> {
    let target = model_dir.join(safetensors_filename);
    if target.is_file() && target.metadata().map(|m| m.len() > 8).unwrap_or(false) {
        return Ok(target);
    }
    let pth_path = model_dir.join(pth_filename);
    if !pth_path.is_file() {
        return Err(format!(
            "Neither {safetensors_filename} nor {pth_filename} was found in {}",
            model_dir.display()
        ));
    }
    log::info!(
        "Converting {} -> {} for audio.cpp {label} runtime",
        pth_path.display(),
        target.display()
    );
    convert_pth_to_safetensors(&pth_path, &target)
}

/// Ensures `audiovae.safetensors` exists in a VoxCPM2 checkpoint directory by converting
/// Hugging Face's `audiovae.pth` in pure Rust when needed.
pub fn ensure_audiovae_safetensors(model_dir: &Path) -> Result<PathBuf, String> {
    ensure_safetensors_from_pth(model_dir, "audiovae.pth", "audiovae.safetensors", "VoxCPM2")
}

/// Ensures `latent_stats.safetensors` exists in a dots.tts checkpoint directory by converting
/// Hugging Face's `latent_stats.pt` in pure Rust when needed.
pub fn ensure_dots_latent_stats_safetensors(model_dir: &Path) -> Result<PathBuf, String> {
    ensure_safetensors_from_pth(
        model_dir,
        "latent_stats.pt",
        "latent_stats.safetensors",
        "dots.tts",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    fn build_synthetic_pickle_state_dict() -> Vec<u8> {
        let mut p = Vec::new();
        p.extend_from_slice(&[0x80, 0x02]); // PROTO 2
        // GLOBAL collections.OrderedDict
        p.extend_from_slice(b"ccollections\nOrderedDict\n");
        p.push(b')'); // EMPTY_TUPLE
        p.push(b'R'); // REDUCE -> OrderedDict()
        p.push(b'('); // MARK

        // key "state_dict"
        p.push(b'X');
        p.extend_from_slice(&(10u32.to_le_bytes()));
        p.extend_from_slice(b"state_dict");

        // inner OrderedDict
        p.extend_from_slice(b"ccollections\nOrderedDict\n");
        p.push(b')');
        p.push(b'R');
        p.push(b'(');

        // tensor 1: "encoder.bias" shape [2], F32 in data/0
        p.push(b'X');
        p.extend_from_slice(&(12u32.to_le_bytes()));
        p.extend_from_slice(b"encoder.bias");
        p.extend_from_slice(b"ctorch._utils\n_rebuild_tensor_v2\n");
        p.push(b'(');
        // storage tuple: ("storage", FloatStorage, "0", "cpu", 2)
        p.push(b'(');
        p.extend_from_slice(&[0x8c, 7]);
        p.extend_from_slice(b"storage");
        p.extend_from_slice(b"ctorch\nFloatStorage\n");
        p.extend_from_slice(&[0x8c, 1]);
        p.extend_from_slice(b"0");
        p.extend_from_slice(&[0x8c, 3]);
        p.extend_from_slice(b"cpu");
        p.extend_from_slice(b"K\x02");
        p.push(b't');
        p.push(b'Q'); // BINPERSID
        p.extend_from_slice(b"K\x00"); // offset 0
        p.extend_from_slice(b"K\x02\x85"); // shape (2,) via TUPLE1
        p.extend_from_slice(b"K\x01\x85"); // stride (1,) via TUPLE1
        p.push(0x89); // NEWFALSE
        p.push(b')'); // empty hooks
        p.push(b't'); // tuple
        p.push(b'R'); // _rebuild_tensor_v2(...)

        // tensor 2: "decoder.matrix" non-contiguous offset 1 shape [2, 2] stride [1, 2] in data/1 (I32)
        p.push(b'X');
        p.extend_from_slice(&(14u32.to_le_bytes()));
        p.extend_from_slice(b"decoder.matrix");
        p.extend_from_slice(b"ctorch._utils\n_rebuild_tensor_v2\n");
        p.push(b'(');
        p.push(b'(');
        p.extend_from_slice(&[0x8c, 7]);
        p.extend_from_slice(b"storage");
        p.extend_from_slice(b"ctorch\nIntStorage\n");
        p.extend_from_slice(&[0x8c, 1]);
        p.extend_from_slice(b"1");
        p.extend_from_slice(&[0x8c, 3]);
        p.extend_from_slice(b"cpu");
        p.extend_from_slice(b"K\x05");
        p.push(b't');
        p.push(b'Q');
        p.extend_from_slice(b"K\x01"); // offset 1
        p.extend_from_slice(b"K\x02K\x02\x86"); // shape (2, 2) via TUPLE2
        p.extend_from_slice(b"K\x01K\x02\x86"); // stride (1, 2) via TUPLE2
        p.push(0x89);
        p.push(b')');
        p.push(b't');
        p.push(b'R');

        p.push(b'u'); // inner SETITEMS
        p.push(b'u'); // outer SETITEMS
        p.push(b'.'); // STOP
        p
    }

    #[test]
    fn converts_synthetic_pytorch_pth_zip_with_strided_tensors_to_safetensors() {
        let temp = tempfile::tempdir().expect("temp dir");
        let pth_path = temp.path().join("audiovae.pth");
        let pkl = build_synthetic_pickle_state_dict();

        let file = File::create(&pth_path).expect("create zip");
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default();

        zip.start_file("vae/data.pkl", opts).expect("pkl entry");
        zip.write_all(&pkl).expect("write pkl");

        zip.start_file("vae/byteorder", opts).expect("bo entry");
        zip.write_all(b"little").expect("write byteorder");

        zip.start_file("vae/data/0", opts).expect("data/0");
        for val in [1.5f32, -2.25f32] {
            zip.write_all(&val.to_le_bytes()).expect("write f32");
        }

        zip.start_file("vae/data/1", opts).expect("data/1");
        for val in [99i32, 10, 20, 30, 40] {
            zip.write_all(&val.to_le_bytes()).expect("write i32");
        }
        zip.finish().expect("finish zip");

        let out_path = ensure_audiovae_safetensors(temp.path()).expect("convert pth");
        assert!(out_path.is_file());

        let raw = fs::read(&out_path).expect("read safetensors");
        let header_len = u64::from_le_bytes(raw[..8].try_into().unwrap()) as usize;
        let header_str = std::str::from_utf8(&raw[8..8 + header_len]).expect("header utf8");
        let header: serde_json::Value = serde_json::from_str(header_str).expect("header json");
        let payload = &raw[8 + header_len..];

        assert_eq!(header["encoder.bias"]["dtype"], "F32");
        assert_eq!(header["encoder.bias"]["shape"], serde_json::json!([2]));
        let enc_off = header["encoder.bias"]["data_offsets"].as_array().unwrap();
        let enc_bytes =
            &payload[enc_off[0].as_u64().unwrap() as usize..enc_off[1].as_u64().unwrap() as usize];
        let mut floats = Vec::new();
        for c in enc_bytes.as_chunks::<4>().0 {
            floats.push(f32::from_le_bytes(*c));
        }
        assert_eq!(floats, vec![1.5f32, -2.25f32]);

        assert_eq!(header["decoder.matrix"]["dtype"], "I32");
        assert_eq!(header["decoder.matrix"]["shape"], serde_json::json!([2, 2]));
        let dec_off = header["decoder.matrix"]["data_offsets"].as_array().unwrap();
        let dec_bytes =
            &payload[dec_off[0].as_u64().unwrap() as usize..dec_off[1].as_u64().unwrap() as usize];
        let mut ints = Vec::new();
        for c in dec_bytes.as_chunks::<4>().0 {
            ints.push(i32::from_le_bytes(*c));
        }
        // storage_offset=1, shape=[2,2], stride=[1,2] over [99, 10, 20, 30, 40]:
        // (0,0)->1->10, (0,1)->3->30, (1,0)->2->20, (1,1)->4->40
        assert_eq!(ints, vec![10, 30, 20, 40]);
    }

    #[test]
    #[ignore]
    fn converts_real_voxcpm2_snapshot_when_env_set() {
        let dir = std::env::var("VISIGLOT_REAL_VOXCPM_DIR").expect("VISIGLOT_REAL_VOXCPM_DIR set");
        let out = ensure_audiovae_safetensors(Path::new(&dir)).expect("real VoxCPM2 convert");
        assert!(out.is_file());
    }
}
