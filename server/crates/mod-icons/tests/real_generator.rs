//! 真实生成器的端到端检查：要联网、要几分钟，所以默认不跑。
//! `ICONS_TEST_GENERATOR=<生成器程序> ICONS_TEST_WORK=<工作目录> cargo test -p eve-mod-icons --test real_generator -- --ignored`

use eve_mod_icons::generate::Generator;
use eve_mod_icons::import::{import, MIN_TYPES};
use eve_mod_icons::layout::BUILD_KEY;
use eve_mod_icons::store::Store;

#[tokio::test]
#[ignore]
async fn real_generator_output_imports() {
    let program = std::env::var("ICONS_TEST_GENERATOR").expect("ICONS_TEST_GENERATOR");
    let work = std::env::var("ICONS_TEST_WORK").expect("ICONS_TEST_WORK");
    let generator = Generator {
        program,
        user_agent: "eve-multitool-icons-test".to_owned(),
        work: work.into(),
    };
    let bundles = generator.run().await.unwrap();
    let out = std::env::temp_dir().join(format!("eve-icons-real-{}", std::process::id()));
    let store = Store::new(&out);
    let report = import(&store, &bundles, 1, MIN_TYPES, "t").unwrap();
    println!("{report:?} -> {}", out.display());
    assert!(store.exists(BUILD_KEY));
    assert!(report.types.values().all(|count| *count >= MIN_TYPES));
}
