
document.addEventListener("DOMContentLoaded", function () {

    const menuToggle = document.getElementById("menuButton") || document.getElementById("menuToggle");
    const mainNav = document.getElementById("mainNav");
    const toTop = document.getElementById("toTop");
    const year = document.getElementById("year");


    // Update footer year
    if (year) {
        year.textContent = new Date().getFullYear();
    }


    // Mobile navigation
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


    // Reveal sections when they enter the screen
    const revealElements = document.querySelectorAll(".reveal");

    const revealObserver = new IntersectionObserver(function (entries, observer) {

        entries.forEach(function (entry) {

            if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                observer.unobserve(entry.target);
            }

        });

    }, {
        threshold: 0.12
    });

    revealElements.forEach(function (element, index) {

        element.style.transitionDelay = `${(index % 4) * 90}ms`;

        revealObserver.observe(element);

    });


    // Back to top button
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


    // 3D movement on team cards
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
