// Accès direct à Windows (API Win32, sans PowerShell) : processus, priorité, mémoire, plan d'alimentation.

use std::os::windows::process::CommandExt;
use std::process::{Command, Output};
use std::sync::Mutex;
use std::time::Instant;

use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, PROCESS_TERMINATE,
};

pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct Processus {
    pub pid: u32,
    pub parent: u32,
    pub nom: String,
}

/// Liste des processus : un instantané Toolhelp coûte moins d'une milliseconde.
pub fn processus() -> Vec<Processus> {
    let mut liste = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return liste;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok = Process32FirstW(snap, &mut e);
        while ok != 0 {
            let fin = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
            liste.push(Processus {
                pid: e.th32ProcessID,
                parent: e.th32ParentProcessID,
                nom: String::from_utf16_lossy(&e.szExeFile[..fin]),
            });
            ok = Process32NextW(snap, &mut e);
        }
        CloseHandle(snap);
    }
    liste
}

/// Un processus et tout ce qu'il a lancé, chacun une seule fois. Windows réutilise les numéros : le parent déjà fermé de l'app
/// peut avoir laissé le sien à un de ses enfants, et la liste tournerait en rond sans fin.
pub fn famille(pid: u32, procs: &[Processus]) -> Vec<u32> {
    let mut l = vec![pid];
    let mut vus = std::collections::HashSet::from([pid]);
    let mut i = 0;
    while let Some(parent) = l.get(i).copied() {
        l.extend(procs.iter().filter(|p| p.parent == parent && vus.insert(p.pid)).map(|p| p.pid));
        i += 1;
    }
    l
}

struct Poignee(HANDLE);

impl Poignee {
    fn ouvrir(droits: u32, pid: u32) -> Option<Self> {
        let h = unsafe { OpenProcess(droits, 0, pid) };
        (!h.is_null()).then(|| Self(h))
    }
}

impl Drop for Poignee {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

/// Groupe de processus (« job » Windows) fermé avec l'app : tout outil qu'on y rattache (FFmpeg)
/// est arrêté par Windows quand R6 Cagoule se ferme, plante ou se met à jour. Rien d'autre n'y est mis
/// (les jeux et l'installateur des mises à jour doivent survivre à l'app).
fn groupe_app() -> Option<HANDLE> {
    use std::sync::OnceLock;
    use windows_sys::Win32::System::JobObjects::{
        CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    static GROUPE: OnceLock<usize> = OnceLock::new();
    let h = *GROUPE.get_or_init(|| unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return 0;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(job, JobObjectExtendedLimitInformation, &info as *const _ as *const _, std::mem::size_of_val(&info) as u32);
        // La poignée n'est jamais fermée : Windows la ferme à la fin de l'app, et arrête alors le groupe
        job as usize
    });
    (h != 0).then_some(h as HANDLE)
}

/// Priorité haute sur la carte graphique pour un outil de l'app (capture des clips), comme OBS :
/// quand le jeu occupe la carte à 100 %, la capture reçoit quand même chaque image
/// Renvoie le code de Windows (0 = accepté), pour le journal des clips. Le processus doit déjà utiliser la carte.
pub fn priorite_gpu_haute_pid(pid: u32) -> Option<i32> {
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    type Fonction = unsafe extern "system" fn(HANDLE, i32) -> i32;
    const HAUTE: i32 = 4; // D3DKMT_SCHEDULINGPRIORITYCLASS_HIGH
    // Au-delà de « normale », Windows demande le privilège d'augmenter les priorités (l'app est administrateur)
    activer_privilege("SeIncreaseBasePriorityPrivilege");
    let nom: Vec<u16> = "gdi32.dll\0".encode_utf16().collect();
    unsafe {
        let h = LoadLibraryW(nom.as_ptr());
        if h.is_null() {
            return None;
        }
        let f: Fonction = std::mem::transmute(GetProcAddress(h, b"D3DKMTSetProcessSchedulingPriorityClass\0".as_ptr())?);
        let processus = Poignee::ouvrir(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, pid)?;
        Some(f(processus.0, HAUTE))
    }
}

/// Le calcul du fil en cours passe après le jeu : lecture des replays, pendant que tu joues
pub fn apres_le_jeu() {
    use windows_sys::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL) };
}

/// Active un privilège du jeton de l'app (déjà détenu en administrateur, mais désactivé par défaut)
fn activer_privilege(nom: &str) -> bool {
    use windows_sys::Win32::Security::{AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::OpenProcessToken;
    let nom_w: Vec<u16> = nom.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let mut jeton: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut jeton) == 0 {
            return false;
        }
        let mut p: TOKEN_PRIVILEGES = std::mem::zeroed();
        p.PrivilegeCount = 1;
        let ok = LookupPrivilegeValueW(std::ptr::null(), nom_w.as_ptr(), &mut p.Privileges[0].Luid) != 0 && {
            p.Privileges[0] = LUID_AND_ATTRIBUTES { Luid: p.Privileges[0].Luid, Attributes: SE_PRIVILEGE_ENABLED };
            AdjustTokenPrivileges(jeton, 0, &p, 0, std::ptr::null_mut(), std::ptr::null_mut()) != 0
        };
        CloseHandle(jeton);
        ok
    }
}

/// Rattache un outil lancé par l'app à son groupe : il s'arrêtera avec elle
pub fn attacher_a_l_app(enfant: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
    if let Some(job) = groupe_app() {
        unsafe { AssignProcessToJobObject(job, enfant.as_raw_handle() as HANDLE) };
    }
}

/// Arrête les copies d'un outil de l'app restées ouvertes (versions d'avant le groupe, app tuée…)
pub fn arreter_orphelins(exe: &std::path::Path) -> usize {
    let Some(nom) = exe.file_name().map(|n| n.to_string_lossy().to_lowercase()) else { return 0 };
    let cible = exe.to_string_lossy().to_lowercase();
    processus()
        .into_iter()
        .filter(|p| p.nom.to_lowercase() == nom)
        .filter(|p| chemin_exe(p.pid).is_some_and(|c| c.to_lowercase() == cible))
        .filter(|p| terminer(p.pid))
        .count()
}

pub fn terminer(pid: u32) -> bool {
    Poignee::ouvrir(PROCESS_TERMINATE, pid).map_or(false, |h| unsafe { TerminateProcess(h.0, 0) != 0 })
}

pub fn chemin_exe(pid: u32) -> Option<String> {
    let h = Poignee::ouvrir(PROCESS_QUERY_LIMITED_INFORMATION, pid)?;
    let mut buf = [0u16; 1024];
    let mut taille = buf.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(h.0, 0, buf.as_mut_ptr(), &mut taille) };
    (ok != 0).then(|| String::from_utf16_lossy(&buf[..taille as usize]))
}

/// Mémoire privée d'un processus, en octets.
/// Mémoire d'un processus comme la montre le Gestionnaire des tâches : ensemble de travail privé (mémoire réellement
/// occupée et propre au processus). L'ancienne mesure (mémoire réservée) gonflait l'interface et l'enregistreur.
/// Windows d'avant 1809 : ensemble de travail.
pub fn memoire(pid: u32) -> u64 {
    use windows_sys::Win32::System::ProcessStatus::PROCESS_MEMORY_COUNTERS_EX2;
    let Some(h) = Poignee::ouvrir(PROCESS_QUERY_LIMITED_INFORMATION, pid) else { return 0 };
    unsafe {
        let mut c: PROCESS_MEMORY_COUNTERS_EX2 = std::mem::zeroed();
        c.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
        if GetProcessMemoryInfo(h.0, &mut c as *mut _ as *mut PROCESS_MEMORY_COUNTERS, c.cb) != 0 {
            return c.PrivateWorkingSetSize as u64;
        }
        let mut c: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        c.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if GetProcessMemoryInfo(h.0, &mut c, c.cb) != 0 {
            c.WorkingSetSize as u64
        } else {
            0
        }
    }
}

fn filetime(f: &FILETIME) -> u64 {
    ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64
}

static DERNIER_CPU: Mutex<Option<(Instant, u64)>> = Mutex::new(None);

/// Part du processeur utilisée par l'app depuis le dernier appel, en % de la machine entière.
pub fn cpu_app() -> f64 {
    let temps = unsafe {
        let (mut a, mut b, mut k, mut u): (FILETIME, FILETIME, FILETIME, FILETIME) = std::mem::zeroed();
        GetProcessTimes(GetCurrentProcess(), &mut a, &mut b, &mut k, &mut u);
        filetime(&k) + filetime(&u)
    };
    let maintenant = Instant::now();
    let coeurs = std::thread::available_parallelism().map_or(1, |n| n.get()) as f64;
    let mut dernier = DERNIER_CPU.lock().unwrap();
    let pct = match *dernier {
        Some((t0, c0)) => {
            let ecoule = maintenant.duration_since(t0).as_secs_f64();
            if ecoule > 0.0 { (temps.saturating_sub(c0) as f64 / 1e7) / ecoule / coeurs * 100.0 } else { 0.0 }
        }
        None => 0.0,
    };
    *dernier = Some((maintenant, temps));
    pct
}

/// Lance un programme sans ouvrir de console.
pub fn executer(programme: &str, args: &[&str]) -> std::io::Result<Output> {
    Command::new(programme).args(args).creation_flags(CREATE_NO_WINDOW).output()
}


/// Version du pilote de la carte graphique dédiée (« 591.44 » chez NVIDIA), lue dans le registre
pub fn pilote_graphique() -> Option<String> {
    use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
    let classe = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}").ok()?;
    let lire = |k: String| {
        let c = classe.open_subkey(k).ok()?;
        let (f, v): (String, String) = (c.get_value("ProviderName").ok()?, c.get_value("DriverVersion").ok()?);
        let rang = if f.contains("NVIDIA") { 3 } else if f.contains("Advanced Micro") || f.contains("AMD") { 2 } else if f.contains("Intel") { 1 } else { return None };
        let nombres: Vec<u32> = v.split('.').filter_map(|n| n.parse().ok()).collect();
        Some((rang, nombres, v))
    };
    let (rang, _, v) = classe.enum_keys().flatten().filter(|k| k.starts_with('0')).filter_map(lire).max()?;
    Some(if rang == 3 { version_nvidia(&v) } else { v })
}

/// Version complète de Windows, mises à jour comprises : « 26200.7462 »
pub fn version_windows() -> Option<String> {
    use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
    let c = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion").ok()?;
    let (v, r): (String, u32) = (c.get_value("CurrentBuildNumber").ok()?, c.get_value("UBR").ok()?);
    Some(format!("{v}.{r}"))
}

/// 32.0.15.9144 → 591.44
fn version_nvidia(v: &str) -> String {
    let c: String = v.chars().filter(char::is_ascii_digit).collect();
    if c.len() < 5 { v.into() } else { format!("{}.{}", &c[c.len() - 5..c.len() - 2], &c[c.len() - 2..]) }
}

#[cfg(test)]
mod tests_famille {
    #[test]
    fn priorite_du_fil_seulement() {
        use windows_sys::Win32::System::Threading::{GetCurrentThread, GetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL, THREAD_PRIORITY_NORMAL};
        let lire = || unsafe { GetThreadPriority(GetCurrentThread()) };
        let bas = std::thread::spawn(move || {
            super::apres_le_jeu();
            lire()
        });
        assert_eq!((bas.join().unwrap(), std::thread::spawn(lire).join().unwrap()), (THREAD_PRIORITY_BELOW_NORMAL, THREAD_PRIORITY_NORMAL));
    }

    use super::*;

    #[test]
    fn famille_sans_tourner_en_rond() {
        let p = |pid, parent| Processus { pid, parent, nom: String::new() };
        // L'app (10) a été lancée par 5, fermé depuis ; Windows a redonné le 5 à un de ses enfants
        let procs = [p(10, 5), p(5, 10), p(20, 10), p(30, 20), p(40, 1), p(0, 0), p(4, 0)];
        assert_eq!(famille(10, &procs), [10, 5, 20, 30]);
        assert_eq!(famille(0, &procs), [0, 4], "le processus 0 est son propre parent");
        assert_eq!(famille(99, &procs), [99]);
    }
}
