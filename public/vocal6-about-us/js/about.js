
document.addEventListener("DOMContentLoaded", function () {

    const menuToggle = document.getElementById("menuButton") || document.getElementById("menuToggle");
    const mainNav = document.getElementById("mainNav");
    const toTop = document.getElementById("toTop");
    const year = document.getElementById("year");

    // =====================================
    // FOOTER YEAR
    // =====================================

    if (year) {
        year.textContent = new Date().getFullYear();
    }


    // =====================================
    // MOBILE NAVIGATION
    // =====================================

    if (menuToggle && mainNav) {

        menuToggle.addEventListener("click", function () {

            const isOpen = mainNav.classList.toggle("open");

            menuToggle.setAttribute("aria-expanded", isOpen);

        });

        mainNav.querySelectorAll("a").forEach(function (link) {

            link.addEventListener("click", function () {

                mainNav.classList.remove("open");

                menuToggle.setAttribute("aria-expanded", "false");

            });

        });

    }


    // =====================================
    // VOCAL 6 ABOUT PAGE NAVIGATION
    // =====================================

    const aboutToggle = document.getElementById("aboutMenuToggle");

    const aboutMenu = document.querySelector(".about-menu");

    if (aboutToggle && aboutMenu) {

        aboutToggle.addEventListener("click", function (event) {

            event.stopPropagation();

            const isOpen = aboutMenu.classList.toggle("open");

            aboutToggle.setAttribute("aria-expanded", isOpen);

            aboutToggle.setAttribute(
                "aria-label",
                isOpen ? "Close navigation menu" : "Open navigation menu"
            );

        });


        // Close menu when clicking outside

        document.addEventListener("click", function (event) {

            if (!aboutMenu.contains(event.target)) {

                aboutMenu.classList.remove("open");

                aboutToggle.setAttribute("aria-expanded", "false");

                aboutToggle.setAttribute(
                    "aria-label",
                    "Open navigation menu"
                );

            }

        });


        // Close menu using Escape key

        document.addEventListener("keydown", function (event) {

            if (event.key === "Escape") {

                aboutMenu.classList.remove("open");

                aboutToggle.setAttribute("aria-expanded", "false");

            }

        });


        // Close menu after clicking HOME

        const homeLink = aboutMenu.querySelector(".about-dropdown a");

        if (homeLink) {

            homeLink.addEventListener("click", function () {

                aboutMenu.classList.remove("open");

                aboutToggle.setAttribute("aria-expanded", "false");

            });

        }

    }


    // =====================================
    // REVEAL SECTIONS ON SCROLL
    // =====================================

    const revealElements = document.querySelectorAll(".reveal");

    if ("IntersectionObserver" in window) {

        const revealObserver = new IntersectionObserver(
            function (entries, observer) {

                entries.forEach(function (entry) {

                    if (entry.isIntersecting) {

                        entry.target.classList.add("is-visible");

                        observer.unobserve(entry.target);

                    }

                });

            },
            {
                threshold: 0.12
            }
        );

        revealElements.forEach(function (element, index) {

            element.style.transitionDelay = `${(index % 4) * 90}ms`;

            revealObserver.observe(element);

        });

    } else {

        revealElements.forEach(function (element) {

            element.classList.add("is-visible");

        });

    }


    // =====================================
    // BACK TO TOP BUTTON
    // =====================================

    function handleScroll() {

        if (toTop) {

            toTop.classList.toggle("visible", window.scrollY > 500);

        }

    }

    window.addEventListener("scroll", handleScroll, {
        passive: true
    });

    handleScroll();

    if (toTop) {

        toTop.addEventListener("click", function () {

            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });

        });

    }


    // =====================================
    // 3D MOVEMENT ON TEAM CARDS
    // =====================================

    const canHover = window.matchMedia(
        "(hover: hover) and (pointer: fine)"
    ).matches;

    if (canHover) {

        const teamCards = document.querySelectorAll("[data-tilt]");

        teamCards.forEach(function (card) {

            card.addEventListener("pointermove", function (event) {

                const bounds = card.getBoundingClientRect();

                const mouseX = (event.clientX - bounds.left) / bounds.width - 0.5;

                const mouseY = (event.clientY - bounds.top) / bounds.height - 0.5;

                const rotateY = mouseX * 5;

                const rotateX = mouseY * -5;

                card.style.transform = `
                    perspective(900px)
                    rotateX(${rotateX}deg)
                    rotateY(${rotateY}deg)
                    translateY(-3px)
                `;

            });

            card.addEventListener("pointerleave", function () {

                card.style.transform = "";

            });

        });

    }

});
