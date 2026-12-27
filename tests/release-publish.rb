# Exercita assinatura real com chave efêmera e simula apenas o envio ao GitHub.
require "tmpdir"
require "yaml"
require "open3"
require "json"
require "fileutils"
require "digest"

job = YAML.load_file(".github/workflows/release.yml").fetch("jobs").fetch("publish")
script = job.fetch("steps").last.fetch("run")
cli = File.expand_path("node_modules/.bin/tauri")
Dir.mktmpdir do |root|
  FileUtils.cp_r(["scripts","docs","src-tauri/tauri.conf.json","package.json"], root)
  Dir.chdir(root) do
    FileUtils.mkdir_p(["node_modules/.bin","packages","src-tauri"])
    File.rename("tauri.conf.json","src-tauri/tauri.conf.json")
    File.symlink(cli, "node_modules/.bin/tauri")
    key = File.join(root, "fixture.key")
    env = { "GITHUB_REPOSITORY" => "fixture/borax", "TAG" => "v1.2.3",
            "TAURI_SIGNING_PRIVATE_KEY_PATH" => key, "TAURI_SIGNING_PRIVATE_KEY_PASSWORD" => "" }
    raise unless system(cli,"signer","generate","--ci","-p","","-w",key,out: File::NULL)
    raise unless system(env,"node","scripts/release-version.mjs")
    ["mac.dmg","mac.app.tar.gz","BÓRAX setup.exe"].each { |f| File.write("packages/"+f,f) }
    raise if system(env,"node","scripts/release-update.mjs",err: File::NULL)
    File.write("packages/borax.deb","linux")
    raise unless system(env,"node","scripts/release-update.mjs")
    data=JSON.parse(File.read("packages/latest.json"))
    raise unless data["version"]=="1.2.3" && data["platforms"].size==4
    data["platforms"].each_value do |target|
      raise unless target["url"].start_with?("https://github.com/fixture/borax/releases/download/v1.2.3/")
      raise unless target["signature"]==File.read("packages/"+File.basename(target["url"])+".sig").strip
    end
    out, err, status=Open3.capture3(env,"bash","-e","-c","gh() { echo \"$@\"; }\n"+script)
    raise err unless status.success? && out.include?("release create") && out.include?("-- v1.2.3 ")
    raise unless File.readlines("packages/SHA256SUMS").size==5
    File.write("packages/BORAX-1.2.3-linux-amd64.deb","alterado")
    out, _, status=Open3.capture3(env,"bash","-e","-c","gh() { echo \"$@\"; }\n"+script)
    raise if status.success? || out.include?("release create")
  end
end
puts "OK: assinatura, manifesto, checksums e bloqueio de pacote ausente ou alterado"
