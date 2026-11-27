fn main() {
    tauri_build::build();
    
    // Copy python and pybricksdev to resources if they exist
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let out_dir = std::env::var("OUT_DIR").unwrap();
    let target_dir = out_dir
        .split("target")
        .next()
        .unwrap_or(&manifest_dir);
    
    let python_src = std::path::Path::new(&manifest_dir).join("python");
    let pybricksdev_src = std::path::Path::new(&manifest_dir).join("pybricksdev/pybricksdev");
    
    // Copy python folder to resources
    if python_src.exists() && !is_empty(&python_src) {
        let resources_dir = std::path::Path::new(&manifest_dir).join("src-tauri").join("resources");
        let _ = std::fs::create_dir_all(&resources_dir);
        let _ = std::fs::remove_dir_all(resources_dir.join("python"));
        copy_dir_all(&python_src, resources_dir.join("python")).unwrap_or_else(|e| {
            eprintln!("Failed to copy python: {}", e);
        });
    }
    
    // Copy pybricksdev folder to resources
    if pybricksdev_src.exists() {
        let resources_dir = std::path::Path::new(&manifest_dir).join("src-tauri").join("resources");
        let _ = std::fs::create_dir_all(&resources_dir);
        let _ = std::fs::remove_dir_all(resources_dir.join("pybricksdev"));
        copy_dir_all(&pybricksdev_src, resources_dir.join("pybricksdev")).unwrap_or_else(|e| {
            eprintln!("Failed to copy pybricksdev: {}", e);
        });
    }
}

fn is_empty(path: &std::path::Path) -> bool {
    path.read_dir().map_or(true, |mut d| d.next().is_none())
}

fn copy_dir_all(src: &std::path::Path, dst: std::path::PathBuf) -> std::io::Result<()> {
    std::fs::create_dir_all(&dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_all(&entry.path(), dst.join(entry.file_name()))?;
        } else {
            std::fs::copy(entry.path(), dst.join(entry.file_name()))?;
        }
    }
    Ok(())
}
